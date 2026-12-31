/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { Node, Pod } from "@freelensapp/kube-object";
import { observable } from "mobx";
import appPathsStateInjectable from "../../../common/app-paths/app-paths-state.injectable";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import requestAllNodeMetricsInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-metrics-for-all-nodes.injectable";
import isTableColumnHiddenInjectable from "../../../features/user-preferences/common/is-table-column-hidden.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import watchReconnectInjectable from "../../k8s/watch-reconnect/watch-reconnect.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import kubeSelectedUrlParamInjectable from "../kube-detail-params/kube-selected-url.injectable";
import toggleKubeDetailsPaneInjectable from "../kube-detail-params/toggle-details.injectable";
import { renderFor } from "../test-utils/renderFor";
import loadPodsFromAllNamespacesInjectable from "../workloads-pods/load-pods-from-all-namespaces.injectable";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { NodesRoute } from "./route";
import nodeStoreInjectable from "./store.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { DiRender } from "../test-utils/renderFor";
import type { PodStore } from "../workloads-pods/store";

const createPod = (name: string, nodeName: string, phase: string) =>
  new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name,
      resourceVersion: "1",
      uid: name,
      namespace: "default",
      selfLink: `/api/v1/namespaces/default/pods/${name}`,
    },
    spec: { nodeName } as Pod["spec"],
    status: { phase } as Pod["status"],
  });

describe("<NodesRoute />", () => {
  let itemsAccesses: number;
  let getPodsByNode: PodStore["getPodsByNode"];
  let render: DiRender;
  let di: DiContainer;

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(isTableColumnHiddenInjectable, () => () => false);
    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );
    di.override(subscribeStoresInjectable, () => () => () => {});
    di.override(kubeSelectedUrlParamInjectable, () => ({ get: () => "path" }));
    di.override(toggleKubeDetailsPaneInjectable, () => null);
    di.override(appPathsStateInjectable, () => ({ get: () => ({}) }));
    const unreachable = observable.box(false);
    di.override(watchReconnectInjectable, () => ({
      schedule: () => () => {},
      connected: () => {},
      wake: () => {},
      get isClusterUnreachable() {
        return unreachable.get();
      },
    }));
    di.override(loadPodsFromAllNamespacesInjectable, () => () => {});
    di.override(requestAllNodeMetricsInjectable, () => async () => ({}) as never);

    const pods = [
      createPod("running", "node-1", "Running"),
      createPod("pending", "node-1", "Pending"),
      createPod("succeeded", "node-1", "Succeeded"),
      createPod("failed", "node-1", "Failed"),
    ];

    itemsAccesses = 0;
    getPodsByNode = vi.fn((nodeName: string): Pod[] => (nodeName === "node-1" ? [...pods] : []));

    const podStore = { isLoaded: true, getPodsByNode, loadKubeMetrics: async () => {} };

    Object.defineProperty(podStore, "items", {
      get: () => {
        itemsAccesses++;

        return [];
      },
    });

    di.override(podStoreInjectable, () => podStore as unknown as PodStore);

    const nodeStore = di.inject(nodeStoreInjectable);

    nodeStore.loadKubeMetrics = async () => true;
    nodeStore.items.replace([
      new Node({
        apiVersion: "v1",
        kind: "Node",
        metadata: { name: "node-1", resourceVersion: "1", uid: "node-1", selfLink: "/api/v1/nodes/node-1" },
        spec: {},
        status: { allocatable: { pods: "110" } } as Node["status"],
      }),
    ]);
    nodeStore.isLoaded = true;

    render = renderFor(di);
  });

  it("counts only the non-terminated pods of the node from the per-node index", () => {
    const { getByText } = render(<NodesRoute />);

    expect(getByText("2 / 110")).toBeInTheDocument();
    expect(getPodsByNode).toHaveBeenCalledWith("node-1");
    expect(itemsAccesses).toBe(0);
  });
});
