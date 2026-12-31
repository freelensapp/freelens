/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observable, runInAction } from "mobx";
import { describe, expect, it, vi } from "vitest";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import loadPodsFromAllNamespacesInjectable from "./load-pods-from-all-namespaces.injectable";
import podStoreInjectable from "./store.injectable";

import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { PodStore } from "./store";

// The Nodes page subscribes to the pod store (which lists the selected
// namespaces) and then asks for the pods of every namespace. Those are the
// same list when every namespace is selected.
describe("loadPodsFromAllNamespaces", () => {
  const allNamespaces = ["default", "shop"];
  const listOfEveryNamespace = { namespaces: allNamespaces, onLoadFailure: expect.any(Function) };

  const loadWith = (hasSelectedAll: boolean, isLoading = false) => {
    const di = getDiForUnitTesting();
    const loadAll = vi.fn();
    const podStore = observable({ loadAll, isLoading, loadErrors: [] as Error[] }, {}, { deep: false });
    const selection = observable({ hasSelectedAll });

    di.override(podStoreInjectable, () => podStore as unknown as PodStore);
    di.override(clusterFrameContextForNamespacedResourcesInjectable, () => {
      const context: ClusterContext = {
        allNamespaces,
        contextNamespaces: hasSelectedAll ? allNamespaces : ["shop"],
        get hasSelectedAll() {
          return selection.hasSelectedAll;
        },
        isGlobalWatchEnabled: () => true,
        isLoadingAll: () => hasSelectedAll,
      };

      return context;
    });

    return { loaded: di.inject(loadPodsFromAllNamespacesInjectable)(), loadAll, podStore, selection };
  };

  it("does not list the cluster again when every namespace is already selected", async () => {
    const { loaded, loadAll } = loadWith(true);

    await loaded;

    expect(loadAll).not.toHaveBeenCalled();
  });

  it("still lists every namespace when only some of them are selected", async () => {
    const { loaded, loadAll } = loadWith(false);

    await loaded;

    expect(loadAll).toHaveBeenCalledExactlyOnceWith(listOfEveryNamespace);
  });

  // The subscription does not report that its list failed.
  it("lists every namespace, to report a failure, when the list of the subscription fails", async () => {
    const { loaded, loadAll, podStore } = loadWith(true, true);

    runInAction(() => {
      podStore.loadErrors = [new Error("some-error")];
      podStore.isLoading = false;
    });
    await loaded;

    expect(loadAll).toHaveBeenCalledExactlyOnceWith(listOfEveryNamespace);
  });

  it("lists every namespace when the selection changes before the list of the subscription is complete", async () => {
    const { loaded, loadAll, podStore, selection } = loadWith(true, true);

    runInAction(() => {
      selection.hasSelectedAll = false;
      podStore.isLoading = false;
    });
    await loaded;

    expect(loadAll).toHaveBeenCalledExactlyOnceWith(listOfEveryNamespace);
  });
});
