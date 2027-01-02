/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { computed, observable, runInAction } from "mobx";
import { Cluster } from "../../../common/cluster/cluster";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { ClusterCapacityWithoutMetrics } from "./cluster-capacity-without-metrics";

import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { NodeStore } from "../nodes/store";
import type { PodStore } from "../workloads-pods/store";

const pieChartMock = vi.fn();

vi.mock("../chart", () => ({
  PieChart: (props: unknown) => {
    pieChartMock(props);

    return <div data-testid="cluster-pie-chart" />;
  },
}));

const pod = {
  getStatusPhase: () => "Running",
  getResources: () => ({ requests: { cpu: 1, memory: 1024 ** 3 }, limits: { cpu: 3, memory: 2 * 1024 ** 3 } }),
  getContainers: () => [{ resources: { requests: { cpu: "1", memory: "1Gi" }, limits: { cpu: "3", memory: "2Gi" } } }],
};

describe("ClusterCapacityWithoutMetrics", () => {
  beforeEach(() => {
    pieChartMock.mockReset();
  });

  const setup = ({
    nodes = ["node-1", "node-2"],
    hasSelectedAll = true,
    canWatchAll = true,
    pods = {},
  }: {
    nodes?: string[];
    hasSelectedAll?: boolean;
    canWatchAll?: boolean;
    pods?: Partial<Pick<PodStore, "isLoaded" | "isLoading" | "loadErrors">>;
  } = {}) => {
    const di = getDiForUnitTesting();
    const navigateToEntitySettings = vi.fn();
    const unsubscribe = vi.fn();
    const subscribeStores = vi.fn(() => unsubscribe);
    const podStore = observable.object(
      { isLoaded: true, isLoading: false, loadErrors: [] as Error[], getPodsByNode: () => [pod], ...pods },
      {},
      { deep: false },
    );

    di.override(
      hostedClusterInjectable,
      () => new Cluster({ contextName: "some-context", id: "some-id", kubeConfigPath: "/some/path" }),
    );
    di.override(navigateToEntitySettingsInjectable, () => navigateToEntitySettings);
    di.override(activeThemeInjectable, () =>
      computed(() => ({ colors: { pieChartDefaultColor: "#123456" } }) as never),
    );
    di.override(
      nodeStoreInjectable,
      () =>
        ({
          items: nodes.map((name) => ({
            getName: () => name,
            status: {
              capacity: { cpu: "4", memory: "8Gi", pods: "110" },
              allocatable: { cpu: "2", memory: "4Gi", pods: "100" },
            },
          })),
        }) as never as NodeStore,
    );
    di.override(podStoreInjectable, () => podStore as never as PodStore);
    di.override(subscribeStoresInjectable, () => subscribeStores);
    di.override(
      clusterFrameContextForNamespacedResourcesInjectable,
      () =>
        ({
          hasSelectedAll,
          allNamespaces: ["default", "kube-system"],
          isLoadingAll: () => true,
          isGlobalWatchEnabled: () => canWatchAll,
        }) as Partial<ClusterContext> as ClusterContext,
    );

    return {
      state: di.inject(userPreferencesStateInjectable),
      render: renderFor(di),
      navigateToEntitySettings,
      podStore,
      subscribeStores,
      unsubscribe,
    };
  };

  it("draws the charts without the usage", () => {
    const { render } = setup();

    render(<ClusterCapacityWithoutMetrics />);

    expect(pieChartMock.mock.calls.map(([{ title, data }]) => [title, data.labels])).toEqual([
      ["CPU", ["Requests: 2.00", "Limits: 6.00", "Allocatable Capacity: 4.00", "Capacity: 8.00"]],
      ["Memory", ["Requests: 2.0GiB", "Limits: 4.0GiB", "Allocatable Capacity: 8.0GiB", "Capacity: 16.0GiB"]],
      ["Pods", ["Usage: 2", "Capacity: 200"]],
    ]);

    for (const [{ data, legendColors }] of pieChartMock.mock.calls.slice(0, 2)) {
      expect(data.datasets.map(({ label }: { label: string }) => label)).toEqual(["Requests", "Limits"]);
      // One color for each label, and the default one.
      expect(legendColors).toHaveLength(data.labels.length);
    }
  });

  it("shows the requests as the headline of the cards with the cards style", () => {
    const { state, render } = setup();

    state.overviewStyle = "cards";
    render(<ClusterCapacityWithoutMetrics />);

    expect(screen.getByTestId("capacity-card-cpu-percent")).toHaveTextContent("50%");
    expect(screen.getByTestId("capacity-card-memory-percent")).toHaveTextContent("25%");
    expect(screen.getByTestId("capacity-card-pods")).toBeInTheDocument();
  });

  it("says that fetching metrics is disabled, and opens the settings of the metrics", () => {
    const { render, navigateToEntitySettings } = setup();

    render(<ClusterCapacityWithoutMetrics />);

    expect(screen.getByTestId("metrics-disabled-message")).toHaveTextContent("Fetching metrics is disabled.");
    fireEvent.click(screen.getByText("Open cluster settings"));
    expect(navigateToEntitySettings).toHaveBeenCalledExactlyOnceWith("some-id", "metrics");
  });

  it.each([
    ["only the selected namespaces can be watched", { hasSelectedAll: false, canWatchAll: false }],
    ["the pods could not be listed", { pods: { loadErrors: [new Error("Forbidden")] } }],
    ["the nodes could not be listed", { nodes: [] }],
  ])("shows the message alone when %s", (_, options) => {
    const { render, subscribeStores } = setup(options);

    render(<ClusterCapacityWithoutMetrics />);

    expect(screen.getByTestId("metrics-disabled-message")).toBeInTheDocument();
    expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();
    expect(subscribeStores).not.toHaveBeenCalled();
  });

  it("follows the pods of every namespace while only a part of them is selected", () => {
    const { render, podStore, subscribeStores, unsubscribe } = setup({
      hasSelectedAll: false,
      pods: { isLoading: true },
    });
    const { unmount } = render(<ClusterCapacityWithoutMetrics />);

    expect(subscribeStores).not.toHaveBeenCalled();
    expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();

    act(() => runInAction(() => (podStore.isLoading = false)));

    expect(subscribeStores).toHaveBeenCalledExactlyOnceWith(
      [podStore],
      expect.objectContaining({ namespaces: ["default", "kube-system"] }),
    );
    expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);

    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
