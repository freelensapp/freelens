/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { noop } from "@freelensapp/utilities";
import { when } from "mobx";
import { useEffect, useState } from "react";

import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { PodStore } from "../workloads-pods/store";

export interface PodsOfAllNamespacesDependencies {
  podStore: PodStore;
  context: ClusterContext;
  subscribeStores: SubscribeStores;
}

/**
 * Has the pod store hold the pods of every namespace, for what the overview sums over the nodes. To be used in an
 * observer.
 *
 * The overview watches the pods of the selected namespaces, and those of a part of them say nothing of the nodes. With a
 * part selected, as at the first opening of a cluster, the pods of every namespace are followed here, unless the user
 * may not watch them.
 *
 * @param isNeeded Whether to follow them yet.
 */
export const usePodsOfAllNamespaces = (
  isNeeded: boolean,
  { podStore, context, subscribeStores }: PodsOfAllNamespacesDependencies,
) => {
  const [followsAllPods, setFollowsAllPods] = useState(false);
  const needsAllPods =
    isNeeded &&
    !context.hasSelectedAll &&
    context.isLoadingAll(context.allNamespaces) &&
    context.isGlobalWatchEnabled();

  useEffect(() => {
    if (!needsAllPods) {
      return;
    }

    let unsubscribe = noop;
    // The end of the load of the selected namespaces would otherwise pass for the end of this one.
    const stopWaiting = when(
      () => !podStore.isLoading,
      () => {
        unsubscribe = subscribeStores([podStore], { namespaces: context.allNamespaces, onLoadFailure: noop });
        setFollowsAllPods(true);
      },
    );

    return () => {
      stopWaiting();
      unsubscribe();
      setFollowsAllPods(false);
    };
  }, [needsAllPods, context, podStore, subscribeStores]);

  return {
    /** Whether the user can have them: they are in the store, or on their way to it. */
    areAvailable: (context.hasSelectedAll || needsAllPods) && podStore.loadErrors.length === 0,
    areLoaded: (context.hasSelectedAll || followsAllPods) && podStore.isLoaded && !podStore.isLoading,
  };
};
