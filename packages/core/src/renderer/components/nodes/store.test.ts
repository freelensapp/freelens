/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { nodeMetricsApiInjectable } from "@freelensapp/kube-api-specifics";
import { NodeMetrics } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import { mock } from "vitest-mock-extended";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import nodeStoreInjectable from "./store.injectable";

import type { NodeMetricsApi } from "@freelensapp/kube-api";

import type { MockProxy } from "vitest-mock-extended";

import type { NodeStore } from "./store";

const nodeMetrics = new NodeMetrics({
  apiVersion: "metrics.k8s.io/v1beta1",
  kind: "NodeMetrics",
  metadata: {
    name: "node-1",
    resourceVersion: "1",
    uid: "node-1",
    selfLink: "/apis/metrics.k8s.io/v1beta1/nodes/node-1",
    namespace: "",
  },
  timestamp: "now",
  window: "30s",
  usage: { cpu: "1", memory: "1Gi" },
});

describe("NodeStore", () => {
  let cluster: Cluster;
  let nodeMetricsApi: MockProxy<NodeMetricsApi>;
  let nodeStore: NodeStore;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    nodeMetricsApi = mock<NodeMetricsApi>();
    nodeMetricsApi.list.mockResolvedValue([nodeMetrics]);

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(hostedClusterInjectable, () => cluster);
    di.override(nodeMetricsApiInjectable, () => nodeMetricsApi);

    nodeStore = di.inject(nodeStoreInjectable);
  });

  it("drops the metrics and requests none while the cluster disables fetching them", async () => {
    await nodeStore.loadKubeMetrics();
    expect(nodeStore.kubeMetrics).toHaveLength(1);

    cluster.preferences.fetchMetrics = false;
    await nodeStore.loadKubeMetrics();

    expect(nodeStore.kubeMetrics).toHaveLength(0);
    expect(nodeMetricsApi.list).toHaveBeenCalledOnce();
  });
});
