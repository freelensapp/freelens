/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { noop } from "@freelensapp/utilities";
import { compareShallow, observable, reaction, runInAction } from "mobx";
import { useEffect, useState } from "react";
import { buildGraph } from "./build-graph";
import { kindKeyOf } from "./kind-key";
import { nodeId, refOf } from "./object-ref";
import { reachAround, reachFrom } from "./reach";
import { type ResolvedKinds, resolveApis } from "./source";

import type { KubeApi } from "@freelensapp/kube-api";
import type { KubeObject } from "@freelensapp/kube-object";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { CreateCustomResourceStore } from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { KindReaders } from "./kind-readers";
import type { MapObjects } from "./map-objects";
import type { ResourceGraph } from "./types";

type MapStore = KubeObjectStore<KubeObject, KubeApi<KubeObject>>;

export interface MapDataDependencies {
  apiManager: ApiManager;
  createStore: CreateCustomResourceStore;
  clusterContext: ClusterContext;
  subscribeStores: SubscribeStores;
}

export interface MapData {
  readonly graph: ResourceGraph;
  readonly isLoading: boolean;
  /** The kinds that could not be listed, at least in one of the namespaces. */
  readonly failedKinds: readonly string[];
  /** Changes with the namespaces that the user selects, and not with those that come and go in the cluster. */
  readonly selection: string;
}

/** The least time between two updates of a map, in milliseconds. */
const updateInterval = 500;

const emptyData: MapData = {
  graph: { nodes: new Map(), edges: [] },
  isLoading: true,
  failedKinds: [],
  selection: "",
};

const keyOfStore = ({ api }: MapStore) => kindKeyOf({ kind: api.kind, apiVersion: api.apiVersionWithGroup });

const readStores = (
  stores: readonly MapStore[],
  asked: MapObjects | undefined,
  { loadedKinds, referenceKinds, hiddenKinds }: ResolvedKinds,
  readers: KindReaders,
  { apiManager, clusterContext }: Pick<MapDataDependencies, "apiManager" | "clusterContext">,
): MapData => {
  if (stores.some((store) => !store.isLoaded && !store.failedLoading)) return emptyData;

  const failedStores = stores.filter((store) => store.loadErrors.length > 0);
  const failedKinds = new Set(failedStores.map(keyOfStore));
  const listedKinds = new Set(stores.map(keyOfStore)).difference(failedKinds);
  // There is nothing of a kind that the cluster does not have.
  const completeKinds = new Set(loadedKinds.map(kindKeyOf)).difference(failedKinds);
  const selected = asked || clusterContext.hasSelectedAll ? undefined : new Set(clusterContext.contextNamespaces);
  const objects = stores.flatMap((store) => (asked ? store.items.slice() : store.contextItems));
  const graph = buildGraph({
    objects,
    refs: asked?.refs,
    referenceKinds,
    hiddenKinds,
    namespaces: asked ? new Set(asked.namespaces) : selected,
    isListed: (kindKey) => listedKinds.has(kindKey),
    isComplete: (kindKey) => completeKinds.has(kindKey),
    readers,
    linkOf: (ref) => apiManager.lookupApiLink(ref),
  });

  /** The objects that are on a map of kinds without a connection, although others of their kinds are not. */
  const aloneIds = () => {
    const scope = { isWholeCluster: clusterContext.hasSelectedAll };

    return objects.filter((object) => readers.isShownAlone(object, scope)).map((object) => nodeId(refOf(object)));
  };

  return {
    // The graph is reached through the hidden kinds, which the view leaves out afterwards.
    graph: asked
      ? reachAround(graph, asked.refs.map(nodeId), asked.expand)
      : reachFrom(graph, readers.mainKinds, aloneIds()),
    isLoading: false,
    failedKinds: failedStores.map((store) => store.api.kind),
    selection: selected ? [...selected].sort().join(" ") : "",
  };
};

/**
 * Loads the kinds of a map and follows them. A map of kinds uses the stores of the application, which hold the selected
 * namespaces. A map of given objects gets stores of its own, because its objects can be in namespaces that are not
 * selected, and loading those into the stores of the application would show them on every other view.
 *
 * The kinds and the objects have to be the same ones for as long as they do not change. New readers only build the graph
 * again.
 */
export const useMapData = (
  kinds: ResolvedKinds,
  readers: KindReaders,
  objects: MapObjects | undefined,
  { apiManager, clusterContext, createStore, subscribeStores }: MapDataDependencies,
): MapData => {
  const [data, setData] = useState(emptyData);
  const [latestReaders] = useState(() => observable.box(readers, { deep: false }));

  useEffect(() => runInAction(() => latestReaders.set(readers)), [latestReaders, readers]);

  useEffect(() => {
    let stop = noop;
    const follow = (stores: MapStore[]) => {
      // The map says itself which kinds could not be listed.
      const unsubscribe = subscribeStores(stores, {
        namespaces: objects && [...objects.namespaces],
        onLoadFailure: noop,
      });
      const stopReaction = reaction(
        () => readStores(stores, objects, kinds, latestReaders.get(), { apiManager, clusterContext }),
        setData,
        // Every event of a watch changes the items: a busy cluster would otherwise rebuild the map many times a second.
        { delay: updateInterval, fireImmediately: true },
      );

      return () => {
        stopReaction();
        unsubscribe();
      };
    };

    // The API of a custom resource is known only once its definition is loaded, which can be after the map shows up.
    const stopApis = reaction(
      () => resolveApis(apiManager, kinds.loadedKinds),
      (apis) => {
        stop();
        stop = follow(
          apis
            .map((api) => (objects ? createStore(api) : apiManager.getStore(api)))
            .filter((store) => store !== undefined) as MapStore[],
        );
      },
      { equals: compareShallow, fireImmediately: true },
    );

    return () => {
      stopApis();
      stop();
    };
  }, [kinds, objects, latestReaders, apiManager, clusterContext, createStore, subscribeStores]);

  return data;
};
