/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observable } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import { Cluster } from "../../../../../common/cluster/cluster";
import { ClusterMetricsResourceType } from "../../../../../common/cluster-types";
import userPreferencesStateInjectable from "../../../../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import activeEntityInternalClusterInjectable from "../get-active-cluster-entity.injectable";
import enabledMetricsInjectable from "../metrics-enabled.injectable";
import metricsStateInjectable from "../metrics-state.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

describe("metrics-enabled", () => {
  let cluster: Cluster;
  let di: DiContainer;

  beforeEach(() => {
    di = getDiForUnitTesting();

    cluster = new Cluster({ contextName: "irrelevant", id: "irrelevant", kubeConfigPath: "irrelevant" });
    const observableCluster = observable.box(cluster);

    di.override(activeEntityInternalClusterInjectable, () => observableCluster);
  });

  it("given cluster has no hidden metrics preferences, should be true for all resources", () => {
    const resourceTypes = Object.values(ClusterMetricsResourceType);

    delete cluster.preferences.hiddenMetrics;
    resourceTypes.forEach((resourceType) => {
      expect(di.inject(enabledMetricsInjectable, resourceType).get()).toBe(true);
    });
  });

  it("given cluster has metrics preferences, but nothing is hidden, should be true for all resources", () => {
    const resourceTypes = Object.values(ClusterMetricsResourceType);

    cluster.preferences.hiddenMetrics = [];

    resourceTypes.forEach((resourceType) => {
      expect(di.inject(enabledMetricsInjectable, resourceType).get()).toBe(true);
    });
  });

  it("given cluster has metrics preferences, and some resource is hidden, should be false", () => {
    cluster.preferences.hiddenMetrics = [ClusterMetricsResourceType.Pod];

    expect(di.inject(enabledMetricsInjectable, ClusterMetricsResourceType.Pod).get()).toBe(false);
  });

  it.each([
    { global: true, own: undefined, expected: true },
    { global: false, own: undefined, expected: false },
    { global: false, own: true, expected: true },
    { global: true, own: false, expected: false },
  ])(
    "given fetching is $global in the preferences and $own in the cluster, should be $expected for all resources",
    ({ global, own, expected }) => {
      di.inject(userPreferencesStateInjectable).fetchMetrics = global;
      cluster.preferences.fetchMetrics = own;

      Object.values(ClusterMetricsResourceType).forEach((resourceType) => {
        expect(di.inject(enabledMetricsInjectable, resourceType).get()).toBe(expected);
        expect(di.inject(metricsStateInjectable, resourceType).get()).toBe(expected ? "shown" : "disabled");
      });
    },
  );

  it.each([true, false])("given a hidden resource and fetching is %s, should be hidden", (fetchMetrics) => {
    cluster.preferences.hiddenMetrics = [ClusterMetricsResourceType.Pod];
    cluster.preferences.fetchMetrics = fetchMetrics;

    expect(di.inject(metricsStateInjectable, ClusterMetricsResourceType.Pod).get()).toBe("hidden");
    expect(di.inject(enabledMetricsInjectable, ClusterMetricsResourceType.Pod).get()).toBe(false);
  });
});
