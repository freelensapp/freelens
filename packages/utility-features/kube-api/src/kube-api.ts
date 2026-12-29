/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Base class for building all kubernetes apis

import assert from "node:assert";
import { JsonApiErrorParsed, stringifyQuery } from "@freelensapp/json-api";
import {
  isJsonApiData,
  isJsonApiDataList,
  isKubeStatusData,
  isPartialJsonApiData,
  KubeObject,
  KubeStatus,
} from "@freelensapp/kube-object";
import { isDefined, noop, WrappedAbortController } from "@freelensapp/utilities";
import { matches, merge } from "es-toolkit/compat";
import { observable } from "mobx";
import { createKubeApiURL, parseKubeApi } from "./kube-api-parse";
import { getWatchFailures } from "./watch-failures";

import type { QueryParams, FetchRequestInit as RequestInit, FetchResponse as Response } from "@freelensapp/json-api";
import type {
  KubeJsonApiData,
  KubeJsonApiDataFor,
  KubeObjectConstructor,
  KubeObjectMetadata,
  KubeObjectScope,
  Scale,
  ScaleCreateOptions,
} from "@freelensapp/kube-object";
import type { LogFunction } from "@freelensapp/logger";
import type { PartialDeep } from "@freelensapp/type-fest";
import type { Disposer } from "@freelensapp/utilities";

import type { Patch } from "rfc6902";

import type { KubeJsonApi } from "./kube-json-api";
import type { IKubeWatchEvent } from "./kube-watch-event";

/**
 * The options used for creating a `KubeApi`
 */
export interface KubeApiOptions<T extends KubeObject, Data extends KubeJsonApiDataFor<T> = KubeJsonApiDataFor<T>>
  extends DerivedKubeApiOptions {
  /**
   * base api-path for listing all resources, e.g. "/api/v1/pods"
   *
   * Must be provided either here or under `objectConstructor.apiBase`
   * @deprecated should be specified by `objectConstructor`
   */
  apiBase?: string;

  /**
   * The constructor for the kube objects returned from the API
   */
  objectConstructor: KubeObjectConstructor<T, Data>;

  /**
   * Must be provided either here or under `objectConstructor.namespaced`
   * @deprecated should be specified by `objectConstructor`
   */
  isNamespaced?: boolean;

  /**
   * Must be provided either here or under `objectConstructor.kind`
   * @deprecated should be specified by `objectConstructor`
   */
  kind?: string;
}

export interface DerivedKubeApiOptions {
  /**
   * If the API uses a different API endpoint (e.g. apiBase) depending on the cluster version,
   * fallback API bases can be listed individually.
   *
   * The first (existing) API base is used in the requests, if apiBase is not found.
   *
   * This option only has effect if {@link DerivedKubeApiOptions.checkPreferredVersion} is `true`.
   */
  fallbackApiBases?: string[];

  /**
   * This option is useful for protecting against newer versions on the same apiBase from being
   * used. So that if a certain type only supports `v1`, or `v2` of some kind and then the `v3`
   * version becomes the `preferredVersion` on the server but still has `v2` then the `v2` version
   * will be used instead.
   *
   * This can help to prevent crashes in the future if the shape of a kind sufficiently changes.
   *
   * The order is important. It should be sorted and the first entry should be the most preferable.
   *
   * This option only has effect if {@link DerivedKubeApiOptions.checkPreferredVersion} is `true`
   */
  allowedUsableVersions?: Partial<Record<string, [string, ...string[]]>>;

  /**
   * If `true` then will check all declared apiBases against the kube api server
   * for the first accepted one.
   *
   * @default false
   */
  checkPreferredVersion?: boolean;

  /**
   * The api instance to use for making requests
   *
   * @default apiKube
   */
  request?: KubeJsonApi;
}

export interface KubeApiQueryParams {
  watch?: boolean | number;
  resourceVersion?: string;
  timeoutSeconds?: number;
  limit?: number; // doesn't work with ?watch
  continue?: string; // might be used with ?limit from second request
  labelSelector?: string | string[]; // restrict list of objects by their labels, e.g. labelSelector: ["label=value"]
  fieldSelector?: string | string[]; // restrict list of objects by their fields, e.g. fieldSelector: "field=name"
}

/**
 * The number of items `KubeApi.list()` asks for per request when the caller gives no `limit`
 * of its own, as `kubectl` does.
 */
export const listPageSize = 500;

export interface KubeApiListOptions {
  namespace?: string;
  reqInit?: RequestInit;

  /**
   * The key the list records its resourceVersion under, instead of the
   * namespace and of all namespaces, which are the positions of the watches
   * of the list. A read for a watch of its own, such as one object by field
   * selector, keeps them apart with the same key as its watch.
   */
  resourceVersionKey?: string;

  /**
   * Returns the object the caller already holds for an item of the list, when the item has not
   * changed since. The list resolves with that object instead of a new one, and the copy a page
   * brings can be freed with the page, so that reading a long list again does not hold all of it
   * in memory twice.
   */
  findUnchanged?: (item: unknown) => KubeObject | undefined;
}

export interface IKubePreferredVersion {
  preferredVersion?: {
    version: string;
  };
}

export interface KubeApiResource {
  categories?: string[];
  group?: string;
  kind: string;
  name: string;
  namespaced: boolean;
  shortNames?: string[];
  singularName: string;
  storageVersionHash?: string;
  verbs: string[];
  version?: string;
}

export interface KubeApiResourceList {
  apiVersion?: string;
  groupVersion?: string;
  kind?: string;
  resources: KubeApiResource[];
}

export interface KubeApiResourceVersion {
  groupVersion: string;
  version: string;
}

export interface KubeApiResourceVersionList {
  apiVersion: string;
  kind: string;
  name: string;
  preferredVersion: KubeApiResourceVersion;
  versions: KubeApiResourceVersion[];
}

const not =
  <T>(fn: (val: T) => boolean) =>
  (val: T) =>
    !fn(val);

const getOrderedVersions = (
  list: KubeApiResourceVersionList,
  allowedUsableVersions: string[] | undefined,
): KubeApiResourceVersion[] =>
  [list.preferredVersion, ...list.versions.filter(not(matches(list.preferredVersion)))].filter(
    ({ version }) => !allowedUsableVersions || allowedUsableVersions.includes(version),
  );

export type PropagationPolicy = undefined | "Orphan" | "Foreground" | "Background";

export interface DeleteOptions {
  /**
   * The duration in seconds before the object should be deleted. Value must be non-negative integer.
   * The value zero indicates delete immediately. If this value is nil, the default grace period for the
   * specified type will be used.
   * Defaults to a per object value if not specified. zero means delete immediately.
   */
  gracePeriodSeconds?: number;

  /**
   * Must be fulfilled before a deletion is carried out. If not possible, a 409 Conflict status will be
   * returned.
   */
  preconditions?: {
    /**
     * Specifies the target ResourceVersion
     */
    resourceVersion?: string;
    /**
     * Specifies the target UID.
     */
    uid?: string;
  };

  /**
   * Deprecated: please use the PropagationPolicy, this field will be deprecated in 1.7.
   * Should the dependent objects be orphaned. If true/false, the "orphan"
   * finalizer will be added to/removed from the object's finalizers list.
   * Either this field or PropagationPolicy may be set, but not both.
   */
  orphanDependents?: boolean;

  /**
   * Whether and how garbage collection will be performed.
   * Either this field or OrphanDependents may be set, but not both.
   * The default policy is decided by the existing finalizer set in the
   * metadata.finalizers and the resource-specific default policy.
   * Acceptable values are: 'Orphan' - orphan the dependents; 'Background' - allow
   * the garbage collector to delete the dependents in the background;
   * 'Foreground' - a cascading policy that deletes all dependents in the
   * foreground.
   */
  propagationPolicy?: PropagationPolicy;

  /**
   * When present, indicates that modifications should not be
   * persisted. An invalid or unrecognized dryRun directive will
   * result in an error response and no further processing of the
   * request. Valid values are:
   * - All: all dry run stages will be processed
   */
  dryRun?: string[];
}

export type KubeApiWatchCallback<T extends KubeJsonApiData = KubeJsonApiData> = (
  data: IKubeWatchEvent<T> | null,
  error: KubeStatus | Response | null | Record<string, unknown>,
) => void;

export interface KubeApiWatchOptions<Object extends KubeObject, Data extends KubeJsonApiDataFor<Object>> {
  /**
   * If the resource is namespaced then the default is `"default"`
   */
  namespace?: string;

  /**
   * This will be called when either an error occurs or some data is received
   */
  callback?: KubeApiWatchCallback<Data>;

  /**
   * This is a way of aborting the request
   */
  abortController?: AbortController;

  /**
   * The ID used for tracking within logs
   */
  watchId?: string;

  /**
   * @default false
   */
  retry?: boolean;

  /**
   * timeout in seconds
   */
  timeout?: number;

  /**
   * Additional query parameters of the watch request, such as a field selector.
   * They are kept when the watch restarts its own request.
   */
  query?: KubeApiQueryParams;

  /**
   * The key the watch keeps the resourceVersion it resumes from under, instead
   * of the namespace. A resourceVersion is the position of one watch stream;
   * streams independent of the list of the resource need keys of their own,
   * or one stream rewinds another or skips events it has not seen.
   */
  resourceVersionKey?: string;

  /**
   * Called each time the watch request is accepted, including the requests
   * that restart it: the connection works, even before the first event, which
   * a resource that seldom changes may not send for a long time.
   */
  onConnect?: () => void;
}

export type KubeApiPatchType = "merge" | "json" | "strategic";

export const patchTypeHeaders: Record<KubeApiPatchType, string> = {
  merge: "application/merge-patch+json",
  json: "application/json-patch+json",
  strategic: "application/strategic-merge-patch+json",
};

export interface ResourceDescriptor {
  /**
   * The name of the kubernetes resource
   */
  name: string;

  /**
   * The namespace that the resource lives in (if the resource is namespaced)
   *
   * Note: if not provided and the resource kind is namespaced, then this defaults to `"default"`
   */
  namespace?: string;
}

export interface SubResourceDescriptor {
  subResource: string;
}

export type SpecificResourceDescriptor<Scope extends KubeObjectScope> = {
  /**
   * The name of the kubernetes resource
   */
  name: string;
} & (Scope extends KubeObjectScope.Cluster
  ? {}
  : Scope extends KubeObjectScope.Namespace
    ? {
        /**
         * The namespace that the resource lives in
         */
        namespace: string;
      }
    : {
        namespace?: string;
      });

export type NamespacedResourceDescriptor = SpecificResourceDescriptor<KubeObjectScope.Namespace>;
export type ClusterScopedResourceDescriptor = SpecificResourceDescriptor<KubeObjectScope.Cluster>;

export interface DeleteResourceDescriptor extends ResourceDescriptor {
  /**
   * This determines how child resources should be handled by kubernetes
   *
   * @default "Background"
   */
  propagationPolicy?: PropagationPolicy;

  /**
   * Additional options for the delete operation
   */
  deleteOptions?: DeleteOptions;
}

export interface KubeApiDependencies {
  logDebug: LogFunction;
  logInfo: LogFunction;
  logWarn: LogFunction;
  logError: LogFunction;
  readonly maybeKubeApi: KubeJsonApi | undefined;
}

export class KubeApi<
  Object extends KubeObject = KubeObject,
  Data extends KubeJsonApiDataFor<Object> = KubeJsonApiDataFor<Object>,
> {
  readonly kind: string;

  readonly apiVersion: string;

  @observable accessor apiBase: string;

  apiPrefix: string;

  apiGroup: string;

  apiVersionPreferred: string | undefined;

  readonly apiResource: string;

  readonly isNamespaced: boolean;

  public readonly objectConstructor: KubeObjectConstructor<Object, Data>;

  protected readonly request: KubeJsonApi;

  protected readonly resourceVersions = new Map<string, string>();

  protected readonly watchDisposer: Disposer | undefined;

  private watchId = 1;

  protected readonly doCheckPreferredVersion: boolean;

  protected readonly fullApiPathname: string;

  protected readonly fallbackApiBases: string[] | undefined;

  protected readonly allowedUsableVersions: Partial<Record<string, string[]>> | undefined;

  constructor(
    protected readonly dependencies: KubeApiDependencies,
    opts: KubeApiOptions<Object, Data>,
  ) {
    const {
      objectConstructor,
      request = this.dependencies.maybeKubeApi,
      kind = objectConstructor.kind,
      isNamespaced,
      apiBase: fullApiPathname = objectConstructor.apiBase,
      checkPreferredVersion: doCheckPreferredVersion = false,
      fallbackApiBases,
      allowedUsableVersions,
    } = opts;

    assert(
      fullApiPathname,
      "apiBase MUST be provided either via KubeApiOptions.apiBase or KubeApiOptions.objectConstructor.apiBase",
    );
    assert(request, "request MUST be provided if not in a cluster page frame context");

    const parsedApi = parseKubeApi(fullApiPathname);

    assert(parsedApi, "apiBase MUST be a valid kube api pathname");

    const { apiBase, apiPrefix, apiGroup, apiVersion, resource } = parsedApi;

    assert(kind, "kind MUST be provided either via KubeApiOptions.kind or KubeApiOptions.objectConstructor.kind");
    assert(apiPrefix, "apiBase MUST be parsable as a kubeApi selfLink style string");

    this.doCheckPreferredVersion = doCheckPreferredVersion;
    this.fallbackApiBases = fallbackApiBases;
    this.allowedUsableVersions = allowedUsableVersions;
    this.fullApiPathname = fullApiPathname;
    this.kind = kind;
    this.isNamespaced = isNamespaced ?? objectConstructor.namespaced ?? false;
    this.apiBase = apiBase;
    this.apiPrefix = apiPrefix;
    this.apiGroup = apiGroup;
    this.apiVersion = apiVersion;
    this.apiResource = resource;
    this.request = request;
    this.objectConstructor = objectConstructor;
  }

  get apiVersionWithGroup() {
    return [this.apiGroup, this.apiVersionPreferred ?? this.apiVersion].filter(Boolean).join("/");
  }

  /**
   * Returns the latest API prefix/group that contains the required resource.
   * First tries fullApiPathname, then urls in order from fallbackApiBases.
   */
  private async getLatestApiPrefixGroup() {
    // Note that this.fullApiPathname is the "full" url, whereas this.apiBase is parsed
    const rawApiBases = [this.fullApiPathname, this.objectConstructor.apiBase, ...(this.fallbackApiBases ?? [])].filter(
      isDefined,
    );
    const apiBases = new Set(rawApiBases);

    for (const apiUrl of apiBases) {
      const parsedApi = parseKubeApi(apiUrl);

      if (!parsedApi) {
        continue;
      }

      try {
        const { apiPrefix, apiGroup, resource } = parsedApi;
        const list = (await this.request.get(`${apiPrefix}/${apiGroup}`)) as KubeApiResourceVersionList;
        const resourceVersions = getOrderedVersions(list, this.allowedUsableVersions?.[apiGroup]);

        for (const resourceVersion of resourceVersions) {
          const { resources } = (await this.request.get(
            `${apiPrefix}/${resourceVersion.groupVersion}`,
          )) as KubeApiResourceList;

          if (resources.some(({ name }) => name === resource)) {
            return {
              apiPrefix,
              apiGroup,
              apiVersionPreferred: resourceVersion.version,
            };
          }
        }
      } catch {
        // ignore exception to try next url
      }
    }

    throw new Error(`Can't find working API for the Kubernetes resource ${this.apiResource}`);
  }

  protected async checkPreferredVersion() {
    if (!this.doCheckPreferredVersion && (this.fallbackApiBases || this.allowedUsableVersions)) {
      throw new Error(
        "checkPreferredVersion must be enabled if either fallbackApiBases or allowedUsableVersions are set in KubeApi",
      );
    }

    if (this.doCheckPreferredVersion && this.apiVersionPreferred === undefined) {
      const { apiPrefix, apiGroup, apiVersionPreferred } = await this.getLatestApiPrefixGroup();

      this.apiPrefix = apiPrefix;
      this.apiGroup = apiGroup;
      this.apiVersionPreferred = apiVersionPreferred;
      this.apiBase = this.computeApiBase();
    }
  }

  setResourceVersion(namespace = "", newVersion: string) {
    this.resourceVersions.set(namespace, newVersion);
  }

  getResourceVersion(namespace = "") {
    return this.resourceVersions.get(namespace);
  }

  async refreshResourceVersion(params?: KubeApiListOptions) {
    return this.list(params, { limit: 1 });
  }

  private computeApiBase(): string {
    return createKubeApiURL({
      apiPrefix: this.apiPrefix,
      apiVersion: this.apiVersionWithGroup,
      resource: this.apiResource,
    });
  }

  /**
   * This method differs from {@link formatUrlForNotListing} because this treats `""` as "all namespaces"
   * NOTE: This is also useful for watching
   * @param namespace The namespace to list in or `""` for all namespaces
   */
  formatUrlForListing(namespace: string | undefined, query?: Partial<KubeApiQueryParams>) {
    const resourcePath = createKubeApiURL({
      apiPrefix: this.apiPrefix,
      apiVersion: this.apiVersionWithGroup,
      resource: this.apiResource,
      namespace: this.isNamespaced ? (namespace ?? "default") : undefined,
    });

    const queryString = query ? stringifyQuery(this.normalizeQuery(query) as QueryParams) : "";

    return resourcePath + (queryString ? `?${queryString}` : "");
  }

  /**
   * Format a URL pathname and query for acting upon a specific resource.
   */
  formatUrlForNotListing({ name, namespace }: Partial<ResourceDescriptor> = {}) {
    return createKubeApiURL({
      apiPrefix: this.apiPrefix,
      apiVersion: this.apiVersionWithGroup,
      resource: this.apiResource,
      namespace: this.isNamespaced ? namespace || "default" : undefined,
      name,
    });
  }

  /**
   * @deprecated use {@link formatUrlForNotListing} or {@link formatUrlForListing} instead
   */
  getUrl(resource?: Partial<ResourceDescriptor>, query?: Partial<KubeApiQueryParams>) {
    if (query) {
      return this.formatUrlForListing(resource?.namespace, query);
    }

    return this.formatUrlForNotListing(resource);
  }

  protected normalizeQuery(query: Partial<KubeApiQueryParams> = {}) {
    if (query.labelSelector) {
      query.labelSelector = [query.labelSelector].flat().join(",");
    }

    if (query.fieldSelector) {
      query.fieldSelector = [query.fieldSelector].flat().join(",");
    }

    return query;
  }

  protected parseResponse(data: unknown, namespace?: string): Object | Object[] | null {
    if (!data) {
      return null;
    }

    const KubeObjectConstructor = this.objectConstructor;

    // process items list response, check before single item since there is overlap
    if (isJsonApiDataList(data, isPartialJsonApiData)) {
      const { apiVersion, items, metadata } = data;

      this.setResourceVersion(namespace, metadata.resourceVersion);
      this.setResourceVersion("", metadata.resourceVersion);

      return items
        .map((item) => {
          // the object the caller already holds, see `findUnchanged` of `KubeApiListOptions`
          if (item instanceof KubeObject) {
            return item as unknown as Object;
          }

          if (item.metadata) {
            this.ensureMetadataSelfLink(item.metadata);
          } else {
            return undefined;
          }

          const object = new KubeObjectConstructor({
            ...(item as Data),
            kind: this.kind,
            apiVersion,
          });

          return object;
        })
        .filter(isDefined);
    }

    // process a single item
    if (isJsonApiData(data)) {
      this.ensureMetadataSelfLink(data.metadata);

      return new KubeObjectConstructor(data as Data);
    }

    if (!Array.isArray(data)) {
      return null;
    }

    // custom apis might return array for list response, e.g. users, groups, etc.
    return data
      .filter(isJsonApiData)
      .map((data) => (this.ensureMetadataSelfLink(data.metadata), data))
      .map((data) => new KubeObjectConstructor(data as Data));
  }

  private ensureMetadataSelfLink<T extends { selfLink?: string; namespace?: string; name: string }>(
    metadata: T,
  ): asserts metadata is T & { selfLink: string } {
    metadata.selfLink ||= createKubeApiURL({
      apiPrefix: this.apiPrefix,
      apiVersion: this.apiVersionWithGroup,
      resource: this.apiResource,
      namespace: metadata.namespace,
      name: metadata.name,
    });
  }

  /**
   * Lists the objects of the resource, in a namespace or in all of them.
   *
   * Without a `limit` of the caller the list is requested in pages of {@link listPageSize},
   * following the `continue` token of each page, and resolves with the items of all of them.
   * A `limit` or a `continue` of the caller makes one request, which returns that page only.
   */
  async list(
    { namespace = "", reqInit, resourceVersionKey, findUnchanged }: KubeApiListOptions = {},
    query?: KubeApiQueryParams,
  ): Promise<Object[] | null> {
    await this.checkPreferredVersion();

    const url = this.formatUrlForListing(namespace);
    const res =
      query?.limit !== undefined || query?.continue !== undefined
        ? await this.requestPage(url, query, reqInit, findUnchanged)
        : await this.requestAllPages(url, query, reqInit, findUnchanged);
    const parsed =
      resourceVersionKey === undefined
        ? this.parseResponse(res, namespace)
        : this.parseResponseUnderKey(res, namespace, resourceVersionKey);

    if (Array.isArray(parsed)) {
      return parsed;
    }

    throw new Error(`GET multiple request to ${url} returned not an array: ${JSON.stringify(parsed)}`);
  }

  private parseResponseUnderKey(res: unknown, namespace: string, resourceVersionKey: string) {
    // parseResponse, which subclasses override, records the resourceVersion of
    // a list under the namespace and all namespaces. Put those back: nothing
    // runs between reading them and restoring them, so no watch event is lost.
    const kept = [namespace, ""].map((key) => [key, this.resourceVersions.get(key)] as const);
    const parsed = this.parseResponse(res, namespace);

    for (const [key, version] of kept) {
      if (version === undefined) {
        this.resourceVersions.delete(key);
      } else {
        this.resourceVersions.set(key, version);
      }
    }

    if (isJsonApiDataList(res, isPartialJsonApiData)) {
      this.setResourceVersion(resourceVersionKey, res.metadata.resourceVersion);
    }

    return parsed;
  }

  /**
   * Requests a list page by page and returns it as one response, with the items of every page
   * in order and the metadata of the last one. The pages share the snapshot of the first, so
   * the `resourceVersion` of the last page is the one of the whole list, and it is recorded only
   * once, when `parseResponse` reads the response this returns.
   *
   * A `continue` token that has expired, which the API server answers with 410 Gone, starts the
   * list again from the first page, once. Any other error, or a second 410, rejects.
   */
  private async requestAllPages(
    url: string,
    query: KubeApiQueryParams | undefined,
    reqInit?: RequestInit,
    findUnchanged?: KubeApiListOptions["findUnchanged"],
  ) {
    try {
      return await this.requestPages(url, query, reqInit, findUnchanged);
    } catch (error) {
      if (!(error instanceof ExpiredContinueError)) {
        throw error;
      }

      try {
        return await this.requestPages(url, query, reqInit, findUnchanged);
      } catch (error) {
        throw error instanceof ExpiredContinueError ? error.gone : error;
      }
    }
  }

  private async requestPages(
    url: string,
    query: KubeApiQueryParams | undefined,
    reqInit?: RequestInit,
    findUnchanged?: KubeApiListOptions["findUnchanged"],
  ) {
    // The API server rejects a `resourceVersion` together with `continue`: the token already
    // holds the snapshot of the first page.
    const { resourceVersion: _resourceVersion, ...continuedQuery } = query ?? {};
    let res = await this.requestPage(url, { ...query, limit: listPageSize }, reqInit, findUnchanged);
    const items: unknown[] = [];

    for (let token = getContinueToken(res); token; token = getContinueToken(res)) {
      items.push(...getPageItems(url, res));
      reqInit?.signal?.throwIfAborted();

      try {
        res = await this.requestPage(
          url,
          { ...continuedQuery, limit: listPageSize, continue: token },
          reqInit,
          findUnchanged,
        );
      } catch (error) {
        throw error instanceof JsonApiErrorParsed && error.code === 410 ? new ExpiredContinueError(error) : error;
      }
    }

    if (items.length === 0) {
      return res;
    }

    return { ...(res as object), items: [...items, ...getPageItems(url, res)] };
  }

  /**
   * Requests one page of a list. The API server sends `items: null` for an empty list of
   * metadata, which this returns as `items: []`. The objects the caller already holds take the
   * place of the items that have not changed, see `findUnchanged` of {@link KubeApiListOptions}.
   */
  private async requestPage(
    url: string,
    query: KubeApiQueryParams,
    reqInit?: RequestInit,
    findUnchanged?: KubeApiListOptions["findUnchanged"],
  ): Promise<unknown> {
    const res: unknown = await this.request.get(url, { query }, reqInit);

    return typeof res === "object" && res !== null && "items" in res && res.items === null
      ? { ...res, items: [] }
      : withHeldObjects(res, findUnchanged);
  }

  async get(desc: ResourceDescriptor, query?: KubeApiQueryParams): Promise<Object | null> {
    await this.checkPreferredVersion();

    const url = this.formatUrlForNotListing(desc);
    const res = await this.request.get(url, { query });
    const parsed = this.parseResponse(res);

    if (Array.isArray(parsed)) {
      throw new Error(`GET single request to ${url} returned an array: ${JSON.stringify(parsed)}`);
    }

    return parsed;
  }

  async create(
    { name, namespace }: Partial<ResourceDescriptor>,
    partialData?: PartialDeep<Object, { recurseIntoArrays: true }>,
  ): Promise<Object | null> {
    await this.checkPreferredVersion();

    const apiUrl = this.formatUrlForNotListing({ namespace });
    const data = merge(partialData, {
      kind: this.kind,
      apiVersion: this.apiVersionWithGroup,
      metadata: {
        name,
        namespace,
      },
    });
    const res = await this.request.post(apiUrl, { data });
    const parsed = this.parseResponse(res);

    if (Array.isArray(parsed)) {
      throw new Error(`POST request to ${apiUrl} returned an array: ${JSON.stringify(parsed)}`);
    }

    return parsed;
  }

  async update({ name, namespace }: ResourceDescriptor, data: PartialDeep<Object>): Promise<Object | null> {
    await this.checkPreferredVersion();
    const apiUrl = this.formatUrlForNotListing({ namespace, name });

    const res = await this.request.put(apiUrl, {
      data: merge(data, {
        metadata: {
          name,
          namespace,
        },
      }),
    });
    const parsed = this.parseResponse(res);

    if (Array.isArray(parsed)) {
      throw new Error(`PUT request to ${apiUrl} returned an array: ${JSON.stringify(parsed)}`);
    }

    return parsed;
  }

  /**
   * An internal method for requesting the `/scale` sub-resource if it exists
   */
  protected async getResourceScale(desc: ResourceDescriptor): Promise<Scale> {
    await this.checkPreferredVersion();
    const apiUrl = this.formatUrlForNotListing(desc);

    const res = await this.request.get(`${apiUrl}/scale`);

    return res as Scale;
  }

  /**
   * An internal method for requesting the `/scale` sub-resource if it exists
   */
  protected async scaleResource(desc: ResourceDescriptor, data: ScaleCreateOptions): Promise<Scale> {
    await this.checkPreferredVersion();
    const apiUrl = this.formatUrlForNotListing(desc);

    const res = await this.request.patch(
      `${apiUrl}/scale`,
      {
        data: { ...data },
      },
      {
        headers: {
          "content-type": patchTypeHeaders.merge,
        },
      },
    );

    return res as Scale;
  }

  async patch(desc: ResourceDescriptor, data: PartialDeep<Object>): Promise<Object | null>;
  async patch(
    desc: ResourceDescriptor,
    data: PartialDeep<Object>,
    strategy: "strategic" | "merge",
  ): Promise<Object | null>;
  async patch(desc: ResourceDescriptor, data: Patch, strategy: "json"): Promise<Object | null>;
  async patch(
    desc: ResourceDescriptor,
    data: PartialDeep<Object> | Patch,
    strategy: KubeApiPatchType,
  ): Promise<Object | null>;
  async patch(
    desc: ResourceDescriptor,
    data: PartialDeep<Object> | Patch,
    strategy: KubeApiPatchType = "strategic",
  ): Promise<Object | null> {
    await this.checkPreferredVersion();
    const apiUrl = this.formatUrlForNotListing(desc);

    const res = await this.request.patch(
      apiUrl,
      { data },
      {
        headers: {
          "content-type": patchTypeHeaders[strategy],
        },
      },
    );
    const parsed = this.parseResponse(res);

    if (Array.isArray(parsed)) {
      throw new Error(`PATCH request to ${apiUrl} returned an array: ${JSON.stringify(parsed)}`);
    }

    return parsed;
  }

  async delete({ propagationPolicy = "Background", deleteOptions, ...desc }: DeleteResourceDescriptor) {
    await this.checkPreferredVersion();
    const apiUrl = this.formatUrlForNotListing(desc);

    // Prepare the delete options data
    const deleteData = deleteOptions
      ? {
          kind: "DeleteOptions",
          apiVersion: "v1",
          ...deleteOptions,
          // Override propagationPolicy if specified in deleteOptions
          ...(deleteOptions.propagationPolicy !== undefined && { propagationPolicy: deleteOptions.propagationPolicy }),
        }
      : undefined;

    return this.request.del(apiUrl, {
      query: {
        propagationPolicy,
      },
      data: deleteData,
    });
  }

  getWatchUrl(namespace?: string, query: KubeApiQueryParams = {}, resourceVersionKey?: string) {
    return this.formatUrlForListing(namespace, {
      watch: 1,
      resourceVersion: this.getResourceVersion(resourceVersionKey ?? namespace),
      ...query,
    });
  }

  watch(opts?: KubeApiWatchOptions<Object, Data>): Disposer {
    let errorReceived = false;
    let timedRetry: NodeJS.Timeout;
    const {
      namespace,
      callback = noop as KubeApiWatchCallback<Data>,
      retry = false,
      timeout = 600,
      watchId = `${this.kind.toLowerCase()}-${this.watchId++}`,
      onConnect,
    } = opts ?? {};

    // Create AbortController for this request
    const abortController = new WrappedAbortController(opts?.abortController);
    const watchUrl = this.getWatchUrl(namespace, opts?.query, opts?.resourceVersionKey);

    // A watch that keeps failing is retried with a new `watchId` by whoever
    // watches, so its failures are told apart by namespace, not by `watchId`.
    const failures = getWatchFailures(this);
    const failuresKey = opts?.resourceVersionKey ?? namespace ?? "";
    // Set when the watch aborts its own request to start it again, which does
    // not stop the watch.
    let restarting = false;
    let working = false;

    const logFailure = (log: LogFunction, failure: string, message: string, ...data: unknown[]) => {
      if (failures.failed(failuresKey, failure)) {
        log(message, ...data);
      } else {
        this.dependencies.logDebug(`${message} (repeated)`, ...data);
      }
    };

    // The watch works again once it delivers an event or its stream ends
    // without an error. An accepted request alone does not count: a stream
    // that breaks right after it would log a recovery and a new failure on
    // every retry.
    const logWorking = () => {
      if (working) {
        return;
      }

      working = true;

      const repeats = failures.recovered(failuresKey);

      if (repeats !== undefined) {
        this.dependencies.logInfo(`watch (${watchId}) recovered ${watchUrl}`, {
          repeatedFailuresLoggedAtDebug: repeats,
        });
      }
    };

    abortController.signal.addEventListener("abort", () => {
      this.dependencies.logDebug(`watch (${watchId}) aborted ${watchUrl}`);
      clearTimeout(timedRetry);

      if (!restarting) {
        failures.stopped(failuresKey);
      }
    });

    const requestParams = timeout ? { query: { timeoutSeconds: timeout } } : {};
    const responsePromise = this.request.getResponse(watchUrl, requestParams, {
      signal: abortController.signal,
    });

    this.dependencies.logDebug(`watch (${watchId}) ${retry === true ? "retried" : "started"} ${watchUrl}`);

    responsePromise
      .then((response) => {
        // True if the current watch request was retried
        let requestRetried = false;

        if (!response.ok) {
          logFailure(
            this.dependencies.logWarn,
            `error response ${response.status}`,
            `watch (${watchId}) error response ${watchUrl}`,
            {
              status: response.status,
            },
          );

          return callback(null, response);
        }

        onConnect?.();

        // Add mechanism to retry in case timeoutSeconds is set but the watch wasn't timed out.
        // This can happen if e.g. network is offline and AWS NLB is used.
        if (timeout) {
          setTimeout(
            () => {
              // We only retry if we haven't retried, haven't aborted and haven't received k8s error
              if (requestRetried || abortController.signal.aborted || errorReceived) {
                return;
              }

              // Close current request
              restarting = true;
              abortController.abort();

              this.dependencies.logDebug(`Watch timeout set, but not retried, retrying now`);

              requestRetried = true;

              // Clearing out any possible timeout, although we don't expect this to be set
              clearTimeout(timedRetry);
              this.watch({ ...opts, namespace, callback, watchId, retry: true });
              // We wait longer than the timeout, as we expect the request to be retried with timeoutSeconds
            },
            timeout * 1000 * 1.1,
          );
        }

        const body = response.body;

        if (!body) {
          logFailure(this.dependencies.logWarn, "no body", `watch (${watchId}) did not return a body`);
          requestRetried = true;

          clearTimeout(timedRetry);
          timedRetry = setTimeout(() => {
            // we did not get any kubernetes errors so let's retry
            this.watch({ ...opts, namespace, callback, watchId, retry: true });
          }, 1000);

          return;
        }

        const retryWhenStreamEnds = (reason: string) => {
          // We only retry if we haven't retried, haven't aborted and haven't received k8s error
          // kubernetes errors (=errorReceived set) should be handled in a callback
          if (requestRetried || abortController.signal.aborted || errorReceived) {
            return;
          }

          this.dependencies.logDebug(`watch (${watchId}) ${reason} ${watchUrl}`);

          requestRetried = true;

          clearTimeout(timedRetry);
          timedRetry = setTimeout(() => {
            // we did not get any kubernetes errors so let's retry
            this.watch({ ...opts, namespace, callback, watchId, retry: true });
          }, 1000);
        };

        const emitLine = (line: string) => {
          try {
            const event = JSON.parse(line) as IKubeWatchEvent<Data>;

            if (event.type === "ERROR" && isKubeStatusData(event.object)) {
              errorReceived = true;

              return callback(null, new KubeStatus(event.object));
            }

            logWorking();
            this.modifyWatchEvent(event, opts?.resourceVersionKey);
            callback(event, null);
          } catch (ignore) {
            // ignore parse errors
          }
        };

        // The body is a WHATWG `ReadableStream` from both Chromium's fetch and
        // undici's, so the newline framing a kube watch response uses has to be
        // reassembled here (this is what `byline` did for the Node stream that
        // node-fetch returned): one chunk can carry several events, and one
        // event can straddle two chunks.
        void (async () => {
          const reader = body.getReader();
          const decoder = new TextDecoder();
          let buffered = "";

          const consume = (text: string) => {
            const lines = (buffered + text).split(/\r\n|[\r\n]/);

            buffered = lines.pop() ?? "";

            for (const line of lines) {
              if (line) {
                emitLine(line);
              }
            }
          };

          try {
            for (;;) {
              const { done, value } = await reader.read();

              if (done) {
                break;
              }

              consume(decoder.decode(value, { stream: true }));
            }

            consume(decoder.decode());

            if (buffered) {
              emitLine(buffered);
            }

            if (!abortController.signal.aborted && !errorReceived) {
              logWorking();
            }

            retryWhenStreamEnds("end");
          } catch (error) {
            if (!abortController.signal.aborted) {
              logFailure(
                this.dependencies.logWarn,
                "stream error",
                `watch (${watchId}) stream error ${watchUrl}`,
                error,
              );
            }

            retryWhenStreamEnds("error");
          }
        })();
      })
      .catch((error: unknown) => {
        if (!abortController.signal.aborted) {
          logFailure(this.dependencies.logError, "threw", `watch (${watchId}) threw ${watchUrl}`, error);
        }
        callback(null, error as Record<string, unknown>);
      });

    return () => {
      abortController.abort();
    };
  }

  protected modifyWatchEvent(event: IKubeWatchEvent<KubeJsonApiData<KubeObjectMetadata>>, resourceVersionKey?: string) {
    if (event.type === "ERROR") {
      return;
    }

    this.ensureMetadataSelfLink(event.object.metadata);

    const { namespace, resourceVersion } = event.object.metadata;

    assert(resourceVersion, "watch events failed to return resourceVersion from kube api");

    if (resourceVersionKey === undefined) {
      this.setResourceVersion(namespace, resourceVersion);
      this.setResourceVersion("", resourceVersion);
    } else {
      this.setResourceVersion(resourceVersionKey, resourceVersion);
    }
  }
}

/**
 * Marks the 410 Gone of a `continue` token that has expired, so that only that error starts a
 * list again, not a 410 of the first page.
 */
class ExpiredContinueError extends Error {
  constructor(public readonly gone: JsonApiErrorParsed) {
    super(String(gone));
  }
}

function getContinueToken(res: unknown): string | undefined {
  if (typeof res !== "object" || res === null || !("metadata" in res)) {
    return undefined;
  }

  const { metadata } = res;

  if (typeof metadata !== "object" || metadata === null || !("continue" in metadata)) {
    return undefined;
  }

  return typeof metadata.continue === "string" && metadata.continue ? metadata.continue : undefined;
}

/**
 * The response of a list with the objects the caller already holds in place of the items that have
 * not changed, see `findUnchanged` of {@link KubeApiListOptions}.
 */
function withHeldObjects(res: unknown, findUnchanged: KubeApiListOptions["findUnchanged"]): unknown {
  if (!findUnchanged || typeof res !== "object" || res === null || !("items" in res) || !Array.isArray(res.items)) {
    return res;
  }

  return { ...res, items: res.items.map((item) => findUnchanged(item) ?? item) };
}

/**
 * The items of a page of a list that takes more than one.
 */
function getPageItems(url: string, res: unknown): unknown[] {
  const items = typeof res === "object" && res !== null && "items" in res ? res.items : undefined;

  if (!Array.isArray(items)) {
    throw new Error(`GET multiple request to ${url} returned a page without a list of items`);
  }

  return items;
}
