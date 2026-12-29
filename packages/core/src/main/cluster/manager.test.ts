/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { computed } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import { KubernetesCluster } from "../../common/catalog-entities";
import catalogEntityRegistryInjectable from "../catalog/entity-registry.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import clusterManagerInjectable from "./manager.injectable";
import visibleClusterInjectable from "./visible-cluster.injectable";

import type { IObservableValue } from "mobx";

import type { ClusterId } from "../../common/cluster-types";

const createEntity = (uid: string) =>
  new KubernetesCluster({
    metadata: { uid, name: uid, labels: {} },
    spec: { kubeconfigPath: "/some-kubeconfig", kubeconfigContext: uid },
    status: { phase: "connected" },
  });

// Extensions pause and resume the work of a cluster frame by it, see `dockTabs` in docs/extensions/api.md.
describe("status.active of the clusters in the catalog", () => {
  let first: KubernetesCluster;
  let second: KubernetesCluster;
  let visibleCluster: IObservableValue<ClusterId | null>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    first = createEntity("first");
    second = createEntity("second");
    visibleCluster = di.inject(visibleClusterInjectable);
    di.inject(catalogEntityRegistryInjectable).addComputedSource(
      "some-source",
      computed(() => [first, second]),
    );
    di.inject(clusterManagerInjectable).init();
  });

  it("is true only for the cluster that is shown", () => {
    visibleCluster.set("first");
    expect([first.status.active, second.status.active]).toEqual([true, false]);

    visibleCluster.set("second");
    expect([first.status.active, second.status.active]).toEqual([false, true]);
  });

  it("is false for all of them while the catalog is shown", () => {
    visibleCluster.set("first");
    visibleCluster.set(null);

    expect([first.status.active, second.status.active]).toEqual([false, false]);
  });
});
