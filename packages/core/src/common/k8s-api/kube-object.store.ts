/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import assert from "node:assert";
import { parseKubeApi } from "@freelensapp/kube-api";
import { isKubeStatusData, KubeStatus } from "@freelensapp/kube-object";
import { isAbortError, noop, object, rejectPromiseBy, waitUntilDefined } from "@freelensapp/utilities";
import autoBind from "auto-bind";
import { action, computed, observable, reaction } from "mobx";
import { ItemStore } from "../item.store";

import type { FetchRequestInit as RequestInit } from "@freelensapp/json-api";
import type {
  DeleteOptions,
  IKubeWatchEvent,
  KubeApi,
  KubeApiPatchType,
  KubeApiQueryParams,
  KubeApiWatchCallback,
} from "@freelensapp/kube-api";
import type { KubeJsonApiDataFor, KubeObject } from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";
import type { PartialDeep } from "@freelensapp/type-fest";
import type { Disposer } from "@freelensapp/utilities";

import type { Patch } from "rfc6902";

import type { ClusterContext } from "../../renderer/cluster-frame-context/cluster-frame-context";
import type { WatchReconnect } from "./watch-reconnect";

export type OnLoadFailure = (error: unknown) => void;

export interface KubeObjectStoreLoadingParams {
  namespaces: string[];
  reqInit?: RequestInit;

  /**
   * A function that is called when listing fails. If set then blocks errors
   * being rejected with
   */
  onLoadFailure?: OnLoadFailure;
}

export interface KubeObjectStoreLoadAllParams {
  namespaces?: string[];
  merge?: boolean;
  reqInit?: RequestInit;

  /**
   * A function that is called when listing fails. If set then blocks errors
   * being rejected with
   */
  onLoadFailure?: OnLoadFailure;
}

export interface KubeObjectStoreSubscribeParams {
  /**
   * A function that is called when listing fails. If set then blocks errors
   * being rejected with
   */
  onLoadFailure?: OnLoadFailure;

  /**
   * An optional parent abort controller
   */
  abortController?: AbortController;
}

export interface KubeObjectStoreSubscribeObjectParams extends KubeObjectStoreSubscribeParams {
  name: string;
  namespace?: string;

  /**
   * The resourceVersion of the object the caller already has. Watching from it
   * catches every change since that object was read.
   */
  resourceVersion?: string;
}

export interface MergeItemsOptions {
  merge?: boolean;
  updateStore?: boolean;
  sort?: boolean;
  filter?: boolean;
  namespaces: string[];
}

export interface StatusProvider<K> {
  getStatuses(items: K[]): Record<string, number>;
}

export interface KubeObjectStoreOptions {
  limit?: number;
  /** The most items kept after a watch event; unlimited when not set. */
  bufferSize?: number;
  /**
   * Keep the items that have not changed when the list is read again, as on each visit of a page
   * or after the watch lost its place, instead of a second copy of all of them until the list ends.
   * For long lists of objects that never change without a new `resourceVersion`: those of a custom
   * resource, for example, do when its schema gets a new default.
   */
  keepUnchangedItems?: boolean;
}

export type KubeApiDataFrom<K extends KubeObject, A> =
  A extends KubeApi<K, infer D> ? (D extends KubeJsonApiDataFor<K> ? D : never) : never;

export type JsonPatch = Patch;

export interface KubeObjectStoreDependencies {
  readonly context: ClusterContext;
  readonly logger: Logger;

  /**
   * Decides when a failed watch starts again. Without it a failed watch
   * starts again after 5 seconds.
   */
  readonly watchReconnect?: WatchReconnect;
}

interface ItemLookups<K> {
  readonly byId: Map<string, K>;
  readonly byPath: Map<string, K>;
}

// The first item of each id and of each self link, as a `find` over the items
// returns it.
const indexItems = <K extends KubeObject>(items: readonly K[]): ItemLookups<K> => {
  const lookups: ItemLookups<K> = { byId: new Map(), byPath: new Map() };

  for (const item of items) {
    const id = item.getId();

    if (!lookups.byId.has(id)) {
      lookups.byId.set(id, item);
    }

    if (!lookups.byPath.has(item.selfLink)) {
      lookups.byPath.set(item.selfLink, item);
    }
  }

  return lookups;
};

export class KubeObjectStore<
  K extends KubeObject = KubeObject,
  A extends KubeApi<K, D> = KubeApi<K, KubeJsonApiDataFor<K>>,
  D extends KubeJsonApiDataFor<K> = KubeApiDataFrom<K, A>,
> extends ItemStore<K> {
  public readonly limit: number | undefined;
  public readonly bufferSize: number;
  private readonly keepUnchangedItems: boolean;

  private readonly loadedNamespaces = observable.box<string[]>();
  private readonly watchingController = new AbortController();

  // What `loadErrors` returns, and the load they are from: a load that a newer
  // one has replaced reports to its caller, but adds nothing here.
  private readonly lastLoadErrors = observable.array<Error>([], { deep: false });
  private currentLoad: object | undefined;

  // Lookups by id and self link run once per row of a list (its menu), once
  // per warning of the cluster overview, and from details and logs. Kept
  // alive, so that the index is built once per change of the items, and only
  // for a store that is looked up in at all: a computed nobody reads is never
  // evaluated.
  private readonly lookups = computed(() => indexItems(this.items), { keepAlive: true });

  constructor(
    protected readonly dependencies: KubeObjectStoreDependencies,
    public readonly api: A,
    opts?: KubeObjectStoreOptions,
  ) {
    super();
    this.limit = opts?.limit;
    this.bufferSize = opts?.bufferSize ?? Infinity;
    this.keepUnchangedItems = opts?.keepUnchangedItems ?? false;

    autoBind(this);
    this.bindWatchEventsUpdater();
  }

  // TODO: Circular dependency: KubeObjectStore -> ClusterFrameContext -> NamespaceStore -> KubeObjectStore
  @computed get contextItems(): K[] {
    const namespaces = new Set(this.dependencies.context.contextNamespaces);

    return this.items.filter((item) => {
      const itemNamespace = item.getNs();

      return !itemNamespace /* cluster-wide */ || namespaces.has(itemNamespace);
    });
  }

  getTotalCount(): number {
    return this.contextItems.length;
  }

  /**
   * The errors of the last load of the store, observable: one for each list
   * that failed, such as one namespace of several that the user may not read.
   * Each is an `Error` whose `cause` is what the request rejected with.
   *
   * A load replaces them when it starts, so a load that succeeds clears them,
   * and so does a change of the selected namespaces, which loads the store
   * again. An aborted load, or one that a newer load has replaced, adds none.
   * A failed list of a watch that lists again adds its error until a list
   * succeeds or the subscription of the watch ends.
   *
   * Unlike `failedLoading`, which a load reporting through `onLoadFailure`
   * leaves `false`, it holds the errors of every load: with `onLoadFailure`
   * each error the callback gets, without it the one error the load failed
   * with.
   */
  @computed get loadErrors(): readonly Error[] {
    return this.lastLoadErrors.slice();
  }

  @action
  private addLoadError(error: unknown) {
    const loadError =
      error instanceof Error ? error : new Error(`Failed to load ${this.api.apiBase}`, { cause: error });

    if (!this.lastLoadErrors.includes(loadError)) {
      this.lastLoadErrors.push(loadError);
    }
  }

  @action
  private removeLoadError(error: Error) {
    this.lastLoadErrors.remove(error);
  }

  get query(): KubeApiQueryParams {
    const { limit } = this;

    if (!limit) {
      return {};
    }

    return { limit };
  }

  getAllByNs(namespace: string | string[], strict = false): K[] {
    const namespaces = [namespace].flat();

    if (namespaces.length) {
      const selected = new Set(namespaces);

      return this.items.filter((item) => {
        const itemNamespace = item.getNs();

        return itemNamespace !== undefined && selected.has(itemNamespace);
      });
    }

    if (!strict) {
      return this.items;
    }

    return [];
  }

  getById(id: string): K | undefined {
    return this.lookups.get().byId.get(id);
  }

  getByName(name: string, namespace?: string): K | undefined {
    return this.items.find((item) => item.getName() === name && (namespace ? item.getNs() === namespace : true));
  }

  getByOwnerReference(apiVersion: string | undefined, kind: string, name: string, namespace: string): K[] {
    return this.items.filter((item) => {
      const ownerRefs = item.getOwnerRefs();
      return (
        item.getNs() === namespace &&
        ownerRefs &&
        ownerRefs.filter(
          (ref) => (!apiVersion || ref.apiVersion === apiVersion) && ref.kind === kind && ref.name === name,
        ).length > 0
      );
    });
  }

  getByPath(path: string): K | undefined {
    return this.lookups.get().byPath.get(path);
  }

  getByLabel(labels: string[] | Partial<Record<string, string>>): K[] {
    if (Array.isArray(labels)) {
      return this.items.filter((item: K) => {
        const itemLabels = item.getLabels();

        return labels.every((label) => itemLabels.includes(label));
      });
    } else {
      return this.items.filter((item: K) => {
        const itemLabels = item.metadata.labels || {};

        return object.entries(labels).every(([key, value]) => itemLabels[key] === value);
      });
    }
  }

  protected async loadItems({ namespaces, reqInit, onLoadFailure }: KubeObjectStoreLoadingParams): Promise<K[]> {
    const isLoadingAll = this.dependencies.context.isLoadingAll(namespaces);
    const findUnchanged = this.keepUnchangedItems ? this.createFindUnchanged() : undefined;

    if (!this.api.isNamespaced || isLoadingAll) {
      if (this.api.isNamespaced) {
        this.loadedNamespaces.set([]);
      }

      const res = this.api.list({ reqInit, findUnchanged }, this.query);

      if (onLoadFailure) {
        try {
          return (await res) ?? [];
        } catch (error) {
          // An aborted request (e.g. the view unmounted before the list
          // arrived) is not a real failure -- let it propagate so the
          // abort-aware catch in `loadAll` can no-op on it instead of
          // surfacing a spurious "Failed to load" error and blanking the list.
          // The signal is checked too, for an error raised after the abort
          // that does not carry the AbortError name.
          if (isAbortError(error) || reqInit?.signal?.aborted) {
            throw error;
          }

          onLoadFailure(new Error(`Failed to load ${this.api.apiBase}`, { cause: error }));

          // reset the store because we are loading all, so that nothing is displayed
          this.items.clear();
          this.selectedItemsIds.clear();

          return [];
        }
      }

      return (await res) ?? [];
    }

    this.loadedNamespaces.set(namespaces);

    const results = await Promise.allSettled(
      namespaces.map((namespace) => this.api.list({ namespace, reqInit, findUnchanged }, this.query)),
    );
    const res: K[] = [];

    for (const result of results) {
      switch (result.status) {
        case "fulfilled":
          // Not push(...items): spreading passes every item as an argument, and a namespace with
          // more than about 125,000 objects of a kind exceeds what a call takes.
          for (const item of result.value ?? []) {
            res.push(item);
          }
          break;

        case "rejected":
          // See the cluster-scoped branch above: an aborted request must
          // propagate, not be reported through onLoadFailure.
          if (isAbortError(result.reason) || reqInit?.signal?.aborted) {
            throw result.reason;
          }

          if (onLoadFailure) {
            onLoadFailure(new Error(`Failed to load ${this.api.apiBase}`, { cause: result.reason }));
          } else {
            // if onLoadFailure is not provided then preserve old behaviour
            throw result.reason;
          }
      }
    }

    return res;
  }

  /**
   * Finds the item of the store for an object of a list, when the object has not changed since the
   * store got it. Kubernetes versions are opaque: only equality counts, as in
   * `updateFromEventsBuffer`.
   */
  private createFindUnchanged() {
    const itemsByUid = new Map(this.items.map((item) => [item.getId(), item]));

    return (data: unknown) => {
      const { uid, resourceVersion } = (data as Partial<KubeJsonApiDataFor<K>>).metadata ?? {};
      const item = uid && resourceVersion ? itemsByUid.get(uid) : undefined;

      return item && item.metadata.resourceVersion === resourceVersion ? item : undefined;
    };
  }

  protected filterItemsOnLoad(items: K[]) {
    return items;
  }

  @action
  async loadAll({
    namespaces,
    merge = true,
    reqInit,
    onLoadFailure,
  }: KubeObjectStoreLoadAllParams = {}): Promise<undefined | K[]> {
    namespaces ??= this.dependencies.context.contextNamespaces;
    this.isLoading = true;

    const load = {};
    const isCurrentLoad = () => this.currentLoad === load && !reqInit?.signal?.aborted;

    this.currentLoad = load;
    this.lastLoadErrors.clear();

    // Only when given: without a callback, loadItems throws on a failed list.
    const reportLoadFailure =
      onLoadFailure &&
      ((error: unknown) => {
        if (isCurrentLoad()) {
          this.addLoadError(error);
        }

        onLoadFailure(error);
      });

    try {
      const items = await this.loadItems({ namespaces, reqInit, onLoadFailure: reportLoadFailure });

      this.mergeItems(items, { merge, namespaces });

      this.isLoaded = true;
      this.failedLoading = false;

      return items;
    } catch (error) {
      // A load aborted via its `reqInit.signal` (e.g. the view unmounted before
      // the list arrived, which happens on essentially every view under
      // `React.StrictMode`) is not a real failure. Nothing is waiting on the
      // result, so bail out without logging, resetting, or flipping
      // `failedLoading` — otherwise a late abort from an unmounted view could
      // wipe items freshly loaded by a remounted one.
      if (isAbortError(error) || reqInit?.signal?.aborted) {
        return undefined;
      }

      console.warn("[KubeObjectStore] loadAll failed", this.api.apiBase, error);

      if (isCurrentLoad()) {
        this.addLoadError(new Error(`Failed to load ${this.api.apiBase}`, { cause: error }));
      }

      this.resetOnError(error);
      this.failedLoading = true;
    } finally {
      this.isLoading = false;
    }

    return undefined;
  }

  @action
  async reloadAll(opts: { force?: boolean; namespaces?: string[]; merge?: boolean } = {}): Promise<undefined | K[]> {
    const { force = false, ...loadingOptions } = opts;

    if (this.isLoading || (this.isLoaded && !force)) {
      return undefined;
    }

    return this.loadAll(loadingOptions);
  }

  @action
  protected mergeItems(
    partialItems: K[],
    { merge = true, updateStore = true, sort = true, filter = true, namespaces }: MergeItemsOptions,
  ): K[] {
    let items = partialItems;

    // update existing items
    if (merge && this.api.isNamespaced) {
      const ns = new Set(namespaces);

      items = [...this.items.filter((item) => !ns.has(item.getNs() as string)), ...partialItems];
    }

    if (filter) items = this.filterItemsOnLoad(items);
    if (sort) items = this.sortItems(items);
    if (updateStore) this.items.replace(items);

    return items;
  }

  protected resetOnError(error: any) {
    if (error) this.reset();
  }

  protected async loadItem(params: { name: string; namespace?: string }): Promise<K | null> {
    return this.api.get(params);
  }

  @action
  async load(params: { name: string; namespace?: string }): Promise<K> {
    const { name, namespace } = params;
    let item: K | null | undefined = this.getByName(name, namespace);

    if (!item) {
      item = await this.loadItem(params);
      assert(item, "Failed to load item from kube");

      const existingItem = this.getById(item.getId());

      if (existingItem) {
        return existingItem;
      }

      const newItems = this.sortItems([...this.items, item]);

      this.items.replace(newItems);
    }

    return item;
  }

  @action
  async loadFromPath(resourcePath: string) {
    const parsedApi = parseKubeApi(resourcePath);

    assert(parsedApi, "resourcePath must be a valid kube api");

    const { namespace, name } = parsedApi;

    assert(name, "name must be part of resourcePath");

    return this.load({ name, namespace });
  }

  protected async createItem(
    params: { name: string; namespace?: string },
    data?: PartialDeep<K, { recurseIntoArrays: true }>,
  ): Promise<K | null> {
    return this.api.create(params, data);
  }

  async create(
    params: { name: string; namespace?: string },
    data?: PartialDeep<K, { recurseIntoArrays: true }>,
  ): Promise<K> {
    const newItem = await this.createItem(params, data);

    assert(newItem, "Failed to create item from kube");

    const existingItem = this.getById(newItem.getId());

    if (existingItem) {
      return existingItem;
    }

    const items = this.sortItems([...this.items, newItem]);

    this.items.replace(items);

    return newItem;
  }

  private postUpdate(newItem: K): K {
    this.putItem(newItem);

    return newItem;
  }

  async patch(item: K, patch: PartialDeep<K>, strategy: "strategic" | "merge"): Promise<K>;
  async patch(item: K, patch: JsonPatch, strategy?: "json"): Promise<K>;
  async patch(item: K, patch: PartialDeep<K> | JsonPatch, strategy: KubeApiPatchType = "json"): Promise<K> {
    let rawItem: K | null;

    if (strategy === "json") {
      if (!Array.isArray(patch)) {
        throw new Error("For 'json' patch strategy, patch must be a JsonPatch array");
      }
      rawItem = await this.api.patch(
        {
          name: item.getName(),
          namespace: item.getNs(),
        },
        patch as JsonPatch,
        strategy,
      );
    } else {
      if (Array.isArray(patch)) {
        throw new Error("For 'strategic' or 'merge' patch strategy, patch must be a PartialDeep<Object>");
      }
      rawItem = await this.api.patch(
        {
          name: item.getName(),
          namespace: item.getNs(),
        },
        patch as PartialDeep<K>,
        strategy,
      );
    }

    assert(rawItem, `Failed to patch ${item.getScopedName()} of ${item.kind} ${item.apiVersion}`);

    return this.postUpdate(rawItem);
  }

  async update(item: K, data: PartialDeep<K>): Promise<K> {
    const rawItem = await this.api.update(
      {
        name: item.getName(),
        namespace: item.getNs(),
      },
      data,
    );

    assert(rawItem, `Failed to update ${item.getScopedName()} of ${item.kind} ${item.apiVersion}`);

    return this.postUpdate(rawItem);
  }

  async remove(item: K) {
    await this.api.delete({ name: item.getName(), namespace: item.getNs() });
    this.selectedItemsIds.delete(item.getId());
  }

  async removeWithOptions(item: K, deleteOptions?: DeleteOptions) {
    await this.api.delete({ name: item.getName(), namespace: item.getNs(), deleteOptions });
    this.selectedItemsIds.delete(item.getId());
  }

  async removeSelectedItems() {
    await Promise.all(this.selectedItems.map((item) => this.remove(item)));
  }

  async removeItems(items: K[]) {
    await Promise.all(items.map((item) => this.remove(item)));
  }

  // collect items from watch-api events to avoid UI blowing up with huge streams of data
  protected readonly eventsBuffer = observable.array<IKubeWatchEvent<D>>([], { deep: false });

  protected bindWatchEventsUpdater(delay = 1000) {
    reaction(
      () => [...this.eventsBuffer],
      () => this.updateFromEventsBuffer(),
      {
        delay,
      },
    );
  }

  /**
   * Ends every watch of the store and refuses new ones, for a store whose API
   * is gone: a watch of a resource the cluster no longer serves only fails.
   */
  stopWatching(): void {
    this.watchingController.abort();
  }

  subscribe({ onLoadFailure, abortController = new AbortController() }: KubeObjectStoreSubscribeParams = {}): Disposer {
    if (abortController.signal.aborted || this.watchingController.signal.aborted) {
      // The subscriber went away before it subscribed, e.g. a view that
      // unmounted while its list was loading, or the store stopped watching.
      // A watch started now would outlive it.
      return noop;
    }

    // The listener goes when the subscriber's watch ends, so that a store that
    // keeps watching does not collect one for every subscription it had.
    this.watchingController.signal.addEventListener("abort", () => abortController.abort(), {
      once: true,
      signal: abortController.signal,
    });

    if (this.api.isNamespaced) {
      void (async () => {
        try {
          const loadedNamespaces = await Promise.race([
            rejectPromiseBy(abortController.signal),
            waitUntilDefined(() => this.loadedNamespaces.get()),
          ]);

          if (this.dependencies.context.isGlobalWatchEnabled() && loadedNamespaces.length === 0) {
            this.watchNamespace("", abortController, { onLoadFailure });
          } else {
            for (const namespace of loadedNamespaces) {
              this.watchNamespace(namespace, abortController, { onLoadFailure });
            }
          }
        } catch (error) {
          console.error(`[KUBE-OBJECT-STORE]: failed to subscribe to ${this.api.apiBase}`, error);
        }
      })();
    } else {
      this.watchNamespace("", abortController, { onLoadFailure });
    }

    return () => abortController.abort();
  }

  /**
   * Watches one object by name, for a view that has only that object. The
   * field selector keeps the watch from listing and sending every object of
   * the resource.
   */
  subscribeObject({
    name,
    namespace,
    resourceVersion,
    onLoadFailure,
    abortController = new AbortController(),
  }: KubeObjectStoreSubscribeObjectParams): Disposer {
    if (abortController.signal.aborted || this.watchingController.signal.aborted) {
      return noop;
    }

    this.watchingController.signal.addEventListener("abort", () => abortController.abort(), {
      once: true,
      signal: abortController.signal,
    });

    const objectNamespace = this.api.isNamespaced ? (namespace ?? "default") : "";
    const fieldSelector = `metadata.name=${name}`;
    // The resourceVersions of the namespace are the positions of its list
    // watch. The events of the object must not move them, and the position of
    // the object watch must not move with them.
    const resourceVersionKey = `object/${objectNamespace}/${name}`;

    if (resourceVersion) {
      this.api.setResourceVersion(resourceVersionKey, resourceVersion);
    }

    this.watchResource({
      namespace: objectNamespace,
      query: { fieldSelector },
      resourceVersionKey,
      abortController,
      onLoadFailure,
      requiresStoreLoaded: false,
      reload: async (signal) => {
        // The read records its resourceVersion under the key of the object
        // watch, which resumes from it, so that no change of the object since
        // is lost, while the positions of the list watches stay where they are.
        const items =
          (await this.api.list(
            { namespace: objectNamespace, resourceVersionKey, reqInit: { signal } },
            { fieldSelector },
          )) ?? [];

        if (signal.aborted) return;

        this.replaceWatchedObject(
          items.find((item) => item.getName() === name && (item.getNs() ?? "") === objectNamespace),
          name,
          objectNamespace,
        );
      },
    });

    return () => abortController.abort();
  }

  @action
  private replaceWatchedObject(item: K | undefined, name: string, namespace: string) {
    const items = this.items.filter(
      (existing) => existing.getName() !== name || (existing.getNs() ?? "") !== namespace,
    );

    if (item) {
      items.push(item);
    }

    this.items.replace(this.sortItems(items));
  }

  private watchNamespace(namespace: string, abortController: AbortController, opts: KubeObjectStoreSubscribeParams) {
    if (!this.api.getResourceVersion(namespace)) {
      return;
    }

    this.watchResource({
      namespace,
      abortController,
      onLoadFailure: opts.onLoadFailure,
      requiresStoreLoaded: true,
      reload: async (signal) => {
        const namespaces = namespace ? [namespace] : this.dependencies.context.contextNamespaces;
        const items = await this.loadItems({ namespaces, reqInit: { signal } });

        if (signal.aborted) return;

        this.mergeItems(items, { merge: Boolean(namespace), namespaces });
      },
    });
  }

  private watchResource({
    namespace,
    query,
    resourceVersionKey,
    abortController,
    onLoadFailure,
    requiresStoreLoaded,
    reload,
  }: {
    namespace: string;
    query?: KubeApiQueryParams;
    resourceVersionKey?: string;
    abortController: AbortController;
    onLoadFailure?: OnLoadFailure;
    requiresStoreLoaded: boolean;
    reload: (signal: AbortSignal) => Promise<void>;
  }) {
    let timedRetry: NodeJS.Timeout;
    let cancelReconnect: Disposer | undefined;
    // Failures in a row since the watch last connected.
    let failures = 0;
    // The resourceVersion of the last watch that failed with a 500 Status.
    let statusFailedFrom: string | undefined;
    // The error of a failed reload, kept until one succeeds.
    let reloadError: Error | undefined;
    const signal = abortController.signal;
    const { watchReconnect } = this.dependencies;

    // The error belongs to the watch: when its subscription ends, no reload
    // will succeed to remove it, and the callbacks below return on the abort.
    signal.addEventListener(
      "abort",
      () => {
        if (reloadError) {
          this.removeLoadError(reloadError);
          reloadError = undefined;
        }
      },
      { once: true },
    );

    const retryLater = (restart: () => void = startNewWatch) => {
      clearTimeout(timedRetry);
      cancelReconnect?.();
      failures += 1;

      if (watchReconnect) {
        cancelReconnect = watchReconnect.schedule(restart, failures);
      } else {
        timedRetry = setTimeout(restart, 5000);
      }
    };

    // A new read gives a resourceVersion the API server still has. Only a
    // read that succeeded replaces the items: the storage may still be
    // failing, and replacing them on a failed read would empty the store,
    // while the watch has only lost its place. A failed read is retried as a
    // failed watch is, and reported once until one succeeds, so that the
    // subscriber does not collect one per retry.
    const reloadAndWatch = () => {
      if (signal.aborted) return;

      void reload(signal).then(
        () => {
          if (signal.aborted) return;

          if (reloadError) {
            this.removeLoadError(reloadError);
            reloadError = undefined;
          }

          startNewWatch();
        },
        (error: unknown) => {
          if (signal.aborted || isAbortError(error)) return;

          if (!reloadError) {
            reloadError = new Error(`Failed to load ${this.api.apiBase}`, { cause: error });
            onLoadFailure?.(reloadError);
          }

          // Again after each failure, for a load of the store that cleared it meanwhile.
          this.addLoadError(reloadError);

          retryLater(reloadAndWatch);
        },
      );
    };

    const onConnect = () => {
      failures = 0;
      statusFailedFrom = undefined;
      watchReconnect?.connected();
    };

    const startNewWatch = () => {
      // A retry or a reload scheduled before the abort must not start a
      // watch the subscriber can no longer stop.
      if (signal.aborted) return;

      this.api.watch({
        namespace,
        query,
        resourceVersionKey,
        abortController,
        callback,
        onConnect,
      });
    };

    const callback: KubeApiWatchCallback<D> = (data, error) => {
      // The fetch of an aborted watch rejects with a DOMException, which is
      // not the `{ type: "aborted" }` shape node-fetch used; without checking
      // the signal the abort would be retried.
      if (
        signal.aborted ||
        (requiresStoreLoaded && !this.isLoaded) ||
        (error as Record<string, unknown> | null)?.type === "aborted"
      ) {
        return;
      }

      if (error instanceof Response) {
        if (error.status === 404 || error.status === 401) {
          // api has gone, or credentials are not permitted, let's not retry
          return;
        }

        if (error.status === 410) {
          // resourceVersion has gone, a retry with it can never succeed
          retryLater(reloadAndWatch);
        } else if (error.status === 500) {
          // Storage that cannot tell a compacted revision apart, such as kine
          // (k3s) or k8s-dqlite (MicroK8s), makes the API server answer a watch
          // from a revision it no longer has with a 500 instead of a 410, and
          // the same resourceVersion then fails on every retry. Such a 500 has
          // a Status body. A 500 freelens-proxy sends itself while the cluster
          // is unreachable is plain text: keep the retry for it, as a read
          // failing then would empty the store. A 500 Status can be transient
          // too, a timeout of the storage for example, when a read would fail
          // as well: read again only when it repeats for the same
          // resourceVersion.
          void error
            .json()
            .catch(() => undefined)
            .then((body) => {
              if (signal.aborted) return;

              const resourceVersion = this.api.getResourceVersion(resourceVersionKey ?? namespace);
              const repeated = isKubeStatusData(body) && resourceVersion === statusFailedFrom;

              if (isKubeStatusData(body)) statusFailedFrom = resourceVersion;
              retryLater(repeated ? reloadAndWatch : startNewWatch);
            });
        } else {
          // not sure what to do, best to retry
          retryLater();
        }
      } else if (error instanceof KubeStatus && error.code === 410) {
        clearTimeout(timedRetry);
        // resourceVersion has gone, let's try to reload
        timedRetry = setTimeout(reloadAndWatch, 1000);
      } else if (error) {
        // not sure what to do, best to retry
        retryLater();
      }

      if (data) {
        // Also for an API whose `watch` does not call `onConnect`.
        failures = 0;
        statusFailedFrom = undefined;
        this.eventsBuffer.push(data);
      }
    };

    signal.addEventListener("abort", () => {
      clearTimeout(timedRetry);
      cancelReconnect?.();
    });
    startNewWatch();
  }

  @action
  protected updateFromEventsBuffer() {
    const events = this.eventsBuffer.clear();

    if (!events.length) return;

    // Build once per flush, so direct array writes, reloads and resets cannot
    // leave a stale index. Tombstones keep later indices valid after a delete.
    const items: (K | undefined)[] = this.getItems();
    const indexByUid = new Map(items.map((item, index) => [item!.getId(), index]));
    let changed = false;
    let needsSort = false;

    for (const event of events) {
      if (event.type === "ERROR") continue;

      try {
        const { type, object } = event;
        const uid = object.metadata?.uid;

        if (!uid) {
          this.dependencies.logger.warn("[KUBE-STORE]: watch event did not have defined .metadata.uid, skipping", {
            event,
          });
          continue;
        }

        const index = indexByUid.get(uid);
        const item = index === undefined ? undefined : items[index];

        switch (type) {
          case "ADDED":
          case "MODIFIED": {
            // Kubernetes versions are opaque: equality alone identifies a
            // replay. Do not construct and bind another copy of the same object.
            if (
              item &&
              object.metadata.resourceVersion &&
              item.metadata.resourceVersion === object.metadata.resourceVersion
            ) {
              break;
            }

            const newItem = new this.api.objectConstructor(object);

            if (index === undefined) {
              indexByUid.set(uid, items.length);
              items.push(newItem);
              needsSort = true;
            } else {
              needsSort ||= this.sortKeyChanged(item!, newItem);
              items[index] = newItem;
            }

            changed = true;
            break;
          }
          case "DELETED":
            if (index !== undefined) {
              items[index] = undefined;
              indexByUid.delete(uid);
              changed = true;
            }
            break;
        }
      } catch (error) {
        this.dependencies.logger.error("[KUBE-STORE]: failed to handle event from watch buffer", { error, event });
      }
    }

    if (changed) {
      const retained = items.filter((item): item is K => item !== undefined).slice(-this.bufferSize);

      this.items.replace(needsSort ? this.sortItems(retained) : retained);
    }
  }
}
