/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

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

  const loadWith = (hasSelectedAll: boolean) => {
    const di = getDiForUnitTesting();
    const loadAll = vi.fn();

    di.override(podStoreInjectable, () => ({ loadAll }) as unknown as PodStore);
    di.override(clusterFrameContextForNamespacedResourcesInjectable, () => {
      const context: ClusterContext = {
        allNamespaces,
        contextNamespaces: hasSelectedAll ? allNamespaces : ["shop"],
        hasSelectedAll,
        isGlobalWatchEnabled: () => true,
        isLoadingAll: () => hasSelectedAll,
      };

      return context;
    });

    di.inject(loadPodsFromAllNamespacesInjectable)();

    return loadAll;
  };

  it("does not list the cluster again when every namespace is already selected", () => {
    expect(loadWith(true)).not.toHaveBeenCalled();
  });

  it("still lists every namespace when only some of them are selected", () => {
    const loadAll = loadWith(false);

    expect(loadAll).toHaveBeenCalledExactlyOnceWith({
      namespaces: allNamespaces,
      onLoadFailure: expect.any(Function),
    });
  });
});
