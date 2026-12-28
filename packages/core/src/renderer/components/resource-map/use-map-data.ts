/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { noop } from "@freelensapp/utilities";
import { compareShallow, reaction } from "mobx";
import { useEffect, useState } from "react";
import { buildGraph } from "./build-graph";
import { kindKeyOf } from "./kind-key";
import { nodeId, refOf } from "./object-ref";
import { reachFrom } from "./reach";
import { type ResolvedKinds, resolveApis } from "./source";

import type { KubeApi } from "@freelensapp/kube-api";
import type { KubeObject } from "@freelensapp/kube-object";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { ResourceGraph } from "./types";

type MapStore = KubeObjectStore<KubeObject, KubeApi<KubeObject>>;

export interface MapDataDependencies {
  apiManager: ApiManager;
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
  { mainKinds, isShownAlone, expectsOf, loadedKinds, referenceKinds, hiddenKinds }: ResolvedKinds,
  { apiManager, clusterContext }: MapDataDependencies,
): MapData => {
  if (stores.some((store) => !store.isLoaded && !store.failedLoading)) return emptyData;

  const failedStores = stores.filter((store) => store.loadErrors.length > 0);
  const failedKinds = new Set(failedStores.map(keyOfStore));
  const listedKinds = new Set(stores.map(keyOfStore)).difference(failedKinds);
  // There is nothing of a kind that the cluster does not have.
  const completeKinds = new Set(loadedKinds.map(kindKeyOf)).difference(failedKinds);
  const namespaces = clusterContext.hasSelectedAll ? undefined : new Set(clusterContext.contextNamespaces);
  const objects = stores.flatMap((store) => store.contextItems);
  const scope = { isWholeCluster: clusterContext.hasSelectedAll };
  const graph = buildGraph({
    objects,
    referenceKinds,
    hiddenKinds,
    namespaces,
    isListed: (kindKey) => listedKinds.has(kindKey),
    isComplete: (kindKey) => completeKinds.has(kindKey),
    expectsOf,
    linkOf: (ref) => apiManager.lookupApiLink(ref),
  });

  return {
    // The graph is reached through the hidden kinds, which the view leaves out afterwards.
    graph: reachFrom(
      graph,
      mainKinds,
      objects.filter((object) => isShownAlone(object, scope)).map((object) => nodeId(refOf(object))),
    ),
    isLoading: false,
    failedKinds: failedStores.map((store) => store.api.kind),
    selection: namespaces ? [...namespaces].sort().join(" ") : "",
  };
};

/**
 * Loads the kinds of a map into the stores of the application, which hold the selected namespaces, and follows them.
 * The kinds have to be the same object for as long as they do not change.
 */
export const useMapData = (
  kinds: ResolvedKinds,
  { apiManager, clusterContext, subscribeStores }: MapDataDependencies,
): MapData => {
  const [data, setData] = useState(emptyData);

  useEffect(() => {
    let stop = noop;
    const follow = (stores: MapStore[]) => {
      // The map says itself which kinds could not be listed.
      const unsubscribe = subscribeStores(stores, { onLoadFailure: noop });
      const stopReaction = reaction(
        () => readStores(stores, kinds, { apiManager, clusterContext, subscribeStores }),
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
        stop = follow(apis.map((api) => apiManager.getStore(api)).filter((store) => store !== undefined) as MapStore[]);
      },
      { equals: compareShallow, fireImmediately: true },
    );

    return () => {
      stopApis();
      stop();
    };
  }, [kinds, apiManager, clusterContext, subscribeStores]);

  return data;
};
