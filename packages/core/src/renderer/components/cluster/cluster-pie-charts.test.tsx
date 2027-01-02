/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, screen } from "@testing-library/react";
import { computed, observable, runInAction } from "mobx";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import { ClusterPieCharts } from "./cluster-pie-charts";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { MetricData } from "../../../common/k8s-api/endpoints/metrics.api";
import type {
  ClusterMetricData,
  ClusterMetricKey,
} from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { NodeStore } from "../nodes/store";
import type { PodStore } from "../workloads-pods/store";
import type { ClusterOverviewMetrics } from "./cluster-metrics.injectable";

const pieChartMock = vi.fn();

vi.mock("../chart", () => ({
  PieChart: (props: unknown) => {
    pieChartMock(props);

    return <div data-testid="cluster-pie-chart" />;
  },
}));

vi.mock("@freelensapp/spinner", () => ({
  Spinner: () => <div data-testid="spinner" />,
}));

vi.mock("./cluster-no-metrics", () => ({
  ClusterNoMetrics: () => <div data-testid="no-metrics-message" />,
}));

function metricWithValue(value: string): MetricData {
  return {
    status: "",
    data: {
      resultType: "",
      result: [
        {
          metric: {},
          values: [[1, value]],
        },
      ],
    },
  };
}

/**
 * The metrics of the overview as the charts read them: what is shown for the selected time range, and which metrics
 * the running refresh has yet to answer.
 */
const fakeOverviewMetrics = ({
  visible,
  pending = () => [],
}: {
  visible: () => Partial<ClusterMetricData>;
  pending?: () => ClusterMetricKey[];
}) =>
  ({
    visible: computed(visible),
    waitsFor: (keys) => keys.some((key) => pending().includes(key) && visible()[key] === undefined),
  }) as Partial<ClusterOverviewMetrics> as ClusterOverviewMetrics;

describe("ClusterPieCharts", () => {
  beforeEach(() => {
    pieChartMock.mockReset();
  });

  const allMetrics = {
    cpuUsage: metricWithValue("1"),
    cpuRequests: metricWithValue("2"),
    cpuAllocatableCapacity: metricWithValue("3"),
    cpuCapacity: metricWithValue("4"),
    memoryUsage: metricWithValue("5"),
    memoryRequests: metricWithValue("6"),
    memoryAllocatableCapacity: metricWithValue("7"),
    memoryCapacity: metricWithValue("8"),
    podUsage: metricWithValue("9"),
    podAllocatableCapacity: metricWithValue("10"),
    podCapacity: metricWithValue("11"),
  };
  const cpuMetrics: ClusterMetricKey[] = [
    "cpuUsage",
    "cpuRequests",
    "cpuLimits",
    "cpuCapacity",
    "cpuAllocatableCapacity",
  ];
  const pick = (keys: ClusterMetricKey[]) =>
    Object.fromEntries(Object.entries(allMetrics).filter(([key]) => !keys.includes(key as ClusterMetricKey)));

  const setupWith = (metrics: { visible: () => Partial<ClusterMetricData>; pending?: () => ClusterMetricKey[] }) => {
    const di = getDiForUnitTesting();
    const render = renderFor(di);

    di.override(activeThemeInjectable, () =>
      computed(() => ({ colors: { pieChartDefaultColor: "#123456" } }) as never),
    );
    di.override(clusterOverviewMetricsInjectable, () => fakeOverviewMetrics(metrics));
    di.override(selectedNodeRoleForMetricsInjectable, () => ({
      value: computed(() => "worker" as const),
      set: vi.fn(),
      nodes: computed(() => [{ getName: () => "worker-1" }] as never),
      hasMasterNodes: computed(() => true),
      hasWorkerNodes: computed(() => true),
    }));

    return { state: di.inject(userPreferencesStateInjectable), render };
  };

  it("shows one spinner while the metrics of every resource are still to come", () => {
    const { render } = setupWith({ visible: () => ({}), pending: () => Object.keys(allMetrics) as ClusterMetricKey[] });

    render(<ClusterPieCharts />);

    expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("spinner")).toHaveLength(1);
  });

  it("draws the charts of the resources that are in, with a spinner for the one still to come", () => {
    const { render } = setupWith({ visible: () => pick(cpuMetrics), pending: () => cpuMetrics });

    render(<ClusterPieCharts />);

    expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(2);
    expect(screen.getAllByTestId("spinner")).toHaveLength(1);
    expect(pieChartMock.mock.calls.map(([props]) => props.title)).toEqual(["Memory", "Pods"]);
  });

  it("shows a card for each resource that is in, with a spinner for the one still to come", () => {
    const { state, render } = setupWith({ visible: () => pick(cpuMetrics), pending: () => cpuMetrics });

    state.overviewStyle = "cards";
    render(<ClusterPieCharts />);

    expect(screen.getByTestId("capacity-card-cpu-waiting")).toBeInTheDocument();
    expect(screen.getByTestId("capacity-card-memory")).toBeInTheDocument();
    expect(screen.getByTestId("capacity-card-pods")).toBeInTheDocument();
  });

  it("keeps the charts of the previous refresh while their metrics are asked again", () => {
    const { render } = setupWith({
      visible: () => allMetrics,
      pending: () => Object.keys(allMetrics) as ClusterMetricKey[],
    });

    render(<ClusterPieCharts />);

    expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
  });

  it("draws the usage of CPU and memory as a part of the capacity, and the requests of what is allocatable", () => {
    const { render } = setupWith({ visible: () => allMetrics });

    render(<ClusterPieCharts />);

    const [cpu, memory] = pieChartMock.mock.calls.map(([props]) => props.data.datasets);

    expect(cpu[0]).toMatchObject({ id: "cpuUsage", data: [1, 3] });
    expect(cpu[1]).toMatchObject({ id: "cpuRequests", data: [2, 1] });
    expect(memory[0]).toMatchObject({ id: "memoryUsage", data: [5, 3] });
    expect(memory[1]).toMatchObject({ id: "memoryRequests", data: [6, 1] });
  });

  it("draws the usage as a part of what is allocatable when the capacity is not known", () => {
    const { render } = setupWith({ visible: () => pick(["memoryCapacity"]) });

    render(<ClusterPieCharts />);

    const [, memory] = pieChartMock.mock.calls.map(([props]) => props.data.datasets);

    expect(memory[0]).toMatchObject({ id: "memoryUsage", data: [5, 2] });
  });

  it("shows the others while the resource whose part failed has no chart", () => {
    const { render } = setupWith({ visible: () => pick(cpuMetrics) });

    render(<ClusterPieCharts />);

    expect(pieChartMock.mock.calls.map(([props]) => props.title)).toEqual(["Memory", "Pods"]);
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
  });

  describe("without Prometheus", () => {
    const setupWithMetricsServer = ({
      reports,
      visible = () => ({}),
      pending,
      hasSelectedAll = true,
      canWatchAll = true,
      pods = {},
    }: {
      reports: string[];
      hasSelectedAll?: boolean;
      canWatchAll?: boolean;
      pods?: Partial<Pick<PodStore, "isLoaded" | "isLoading" | "loadErrors">>;
      visible?: () => Partial<ClusterMetricData>;
      pending?: () => ClusterMetricKey[];
    }) => {
      const di = getDiForUnitTesting();
      const loadKubeMetrics = vi.fn(async () => reports.length > 0);
      const capacity = { cpu: "4", memory: "8Gi", pods: "110" };
      const allocatable = { cpu: "2", memory: "4Gi", pods: "110" };
      const unsubscribe = vi.fn();
      const subscribeStores = vi.fn(() => unsubscribe);
      const podStore = observable.object(
        { isLoaded: true, isLoading: false, loadErrors: [] as Error[], getPodsByNode: () => [], ...pods },
        {},
        { deep: false },
      );

      di.override(activeThemeInjectable, () =>
        computed(() => ({ colors: { pieChartDefaultColor: "#123456" } }) as never),
      );
      di.override(clusterOverviewMetricsInjectable, () => fakeOverviewMetrics({ visible, pending }));
      di.override(selectedNodeRoleForMetricsInjectable, () => ({
        value: computed(() => "worker" as const),
        set: vi.fn(),
        nodes: computed(
          () =>
            ["worker-1", "worker-2"].map((name) => ({
              getName: () => name,
              status: { capacity, allocatable },
            })) as never,
        ),
        hasMasterNodes: computed(() => false),
        hasWorkerNodes: computed(() => true),
      }));
      di.override(
        nodeStoreInjectable,
        () =>
          ({
            loadKubeMetrics,
            getNodeKubeMetrics: (node) =>
              reports.includes(node.getName()) ? { cpu: 0.25, memory: 1024 ** 3 / 2 } : { cpu: NaN, memory: NaN },
          }) as Partial<NodeStore> as NodeStore,
      );
      di.override(podStoreInjectable, () => podStore as Partial<PodStore> as PodStore);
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
        loadKubeMetrics,
        podStore,
        subscribeStores,
        unsubscribe,
      };
    };

    it("shows that there are no metrics when Metrics Server has none either", async () => {
      const { render } = setupWithMetricsServer({ reports: [] });

      render(<ClusterPieCharts />);

      expect(screen.getByTestId("spinner")).toBeInTheDocument();
      expect(await screen.findByTestId("no-metrics-message")).toBeInTheDocument();
      expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
    });

    it("draws the usage that Metrics Server reports", async () => {
      const { render } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"] });

      render(<ClusterPieCharts />);

      expect(await screen.findByText("Current usage reported by Metrics Server.")).toBeInTheDocument();
      expect(screen.queryByTestId("no-metrics-message")).not.toBeInTheDocument();
      expect(pieChartMock.mock.calls.map(([{ title, data }]) => [title, data.labels])).toEqual([
        ["CPU", ["Usage: 0.50", "Requests: 0.00", "Limits: 0.00", "Allocatable Capacity: 4.00", "Capacity: 8.00"]],
        [
          "Memory",
          ["Usage: 1.0GiB", "Requests: N/A", "Limits: N/A", "Allocatable Capacity: 8.0GiB", "Capacity: 16.0GiB"],
        ],
        ["Pods", ["Usage: 0", "Capacity: 220"]],
      ]);
    });

    it("takes only the nodes that Metrics Server reports, and says so", async () => {
      const { render } = setupWithMetricsServer({ reports: ["worker-2"] });

      render(<ClusterPieCharts />);

      expect(await screen.findByText("Current usage reported by Metrics Server for 1 of 2 nodes.")).toBeInTheDocument();
      expect(pieChartMock.mock.calls[0][0].data.labels).toEqual(
        expect.arrayContaining(["Usage: 0.25", "Allocatable Capacity: 2.00"]),
      );
    });

    it("hides the usage of the previous refresh when Metrics Server stops answering", async () => {
      vi.useFakeTimers();

      try {
        const { render, loadKubeMetrics } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"] });

        render(<ClusterPieCharts />);
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);

        loadKubeMetrics.mockResolvedValue(false);
        await act(() => vi.advanceTimersByTimeAsync(30_000));

        expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();
        expect(screen.getByTestId("no-metrics-message")).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      ["only the selected namespaces can be watched", { hasSelectedAll: false, canWatchAll: false }],
      ["the pods could not be listed", { pods: { loadErrors: [new Error("Forbidden")] } }],
    ])("shows nothing of the pods when %s", async (_, options) => {
      const { render } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"], ...options });

      render(<ClusterPieCharts />);
      await screen.findByText("Current usage reported by Metrics Server.");

      expect(pieChartMock.mock.calls.map(([{ title }]) => title)).toEqual(["CPU", "Memory"]);
      expect(pieChartMock.mock.calls[0][0].data.labels).toEqual(
        expect.arrayContaining(["Requests: N/A", "Limits: N/A"]),
      );
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
    });

    it("follows the pods of every namespace while only a part of them is selected", async () => {
      const { render, podStore, subscribeStores, unsubscribe } = setupWithMetricsServer({
        reports: ["worker-1", "worker-2"],
        hasSelectedAll: false,
        pods: { isLoading: true },
      });
      const { unmount } = render(<ClusterPieCharts />);

      await screen.findByText("Current usage reported by Metrics Server.");

      // The pods of the selected namespaces are still loading.
      expect(subscribeStores).not.toHaveBeenCalled();
      expect(screen.getByTestId("spinner")).toBeInTheDocument();

      act(() => runInAction(() => (podStore.isLoading = false)));

      expect(subscribeStores).toHaveBeenCalledExactlyOnceWith(
        [podStore],
        expect.objectContaining({ namespaces: ["default", "kube-system"] }),
      );
      expect(pieChartMock.mock.calls.at(-1)?.[0].data.labels).toEqual(["Usage: 0", "Capacity: 220"]);
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();

      unmount();
      expect(unsubscribe).toHaveBeenCalledOnce();
    });

    it("does not follow the pods by itself when every namespace is selected", async () => {
      const { render, subscribeStores } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"] });

      render(<ClusterPieCharts />);
      await screen.findByText("Current usage reported by Metrics Server.");

      expect(subscribeStores).not.toHaveBeenCalled();
    });

    it("waits with the chart of the pods until they are loaded", async () => {
      const { render } = setupWithMetricsServer({
        reports: ["worker-1", "worker-2"],
        pods: { isLoaded: false, isLoading: true },
      });

      render(<ClusterPieCharts />);
      await screen.findByText("Current usage reported by Metrics Server.");

      expect(pieChartMock.mock.calls.map(([{ title }]) => title)).toEqual(["CPU", "Memory"]);
      expect(screen.getByTestId("spinner")).toBeInTheDocument();
    });

    it("shows it in the cards with the cards style", async () => {
      const { state, render } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"] });

      state.overviewStyle = "cards";
      render(<ClusterPieCharts />);

      expect(await screen.findByTestId("capacity-card-cpu")).toHaveTextContent("0.50");
      // A part of the capacity, as the usage from Prometheus is.
      expect(screen.getByTestId("capacity-card-cpu-percent")).toHaveTextContent("6%");
      expect(screen.getByTestId("capacity-card-memory")).toBeInTheDocument();
      expect(screen.getByTestId("capacity-card-pods")).toBeInTheDocument();
    });

    it("keeps it while Prometheus is asked again, and until it answers", async () => {
      const visible = observable.box<Partial<ClusterMetricData>>({});
      const pending = observable.box<ClusterMetricKey[]>([]);
      const { render } = setupWithMetricsServer({
        reports: ["worker-1", "worker-2"],
        visible: () => visible.get(),
        pending: () => pending.get(),
      });

      render(<ClusterPieCharts />);
      await screen.findByText("Current usage reported by Metrics Server.");

      act(() => runInAction(() => pending.set(Object.keys(allMetrics) as ClusterMetricKey[])));

      expect(screen.getByText("Current usage reported by Metrics Server.")).toBeInTheDocument();
      expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();

      act(() =>
        runInAction(() => {
          pending.set([]);
          visible.set(allMetrics);
        }),
      );

      expect(screen.queryByText("Current usage reported by Metrics Server.")).not.toBeInTheDocument();
      expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);
    });

    it("does not ask Metrics Server when Prometheus has metrics", () => {
      const { render, loadKubeMetrics } = setupWithMetricsServer({
        reports: ["worker-1", "worker-2"],
        visible: () => allMetrics,
      });

      render(<ClusterPieCharts />);

      expect(loadKubeMetrics).not.toHaveBeenCalled();
    });

    it("does not ask again while Metrics Server has yet to answer", async () => {
      vi.useFakeTimers();

      try {
        const { render, loadKubeMetrics } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"] });

        loadKubeMetrics.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(true), 45_000)));
        render(<ClusterPieCharts />);

        await act(() => vi.advanceTimersByTimeAsync(45_000));
        expect(loadKubeMetrics).toHaveBeenCalledTimes(1);

        await act(() => vi.advanceTimersByTimeAsync(15_000));
        expect(loadKubeMetrics).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("refreshes every 30 seconds until it is closed", async () => {
      vi.useFakeTimers();

      try {
        const { render, loadKubeMetrics } = setupWithMetricsServer({ reports: ["worker-1", "worker-2"] });
        const { unmount } = render(<ClusterPieCharts />);

        await act(() => vi.advanceTimersByTimeAsync(30_000));
        expect(loadKubeMetrics).toHaveBeenCalledTimes(2);

        unmount();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(loadKubeMetrics).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("takes the pod capacity from the status of the nodes when the provider has no metric of it", () => {
    const di = getDiForUnitTesting();
    const render = renderFor(di);
    const noSeries: MetricData = { status: "success", data: { resultType: "matrix", result: [] } };
    const node = (capacity: string, allocatable: string) => ({
      getName: () => "worker",
      status: { capacity: { pods: capacity }, allocatable: { pods: allocatable } },
    });

    di.override(activeThemeInjectable, () =>
      computed(() => ({ colors: { pieChartDefaultColor: "#123456" } }) as never),
    );
    di.override(clusterOverviewMetricsInjectable, () =>
      fakeOverviewMetrics({
        visible: () => ({
          cpuUsage: metricWithValue("1"),
          cpuRequests: metricWithValue("2"),
          cpuAllocatableCapacity: metricWithValue("3"),
          cpuCapacity: metricWithValue("4"),
          memoryUsage: metricWithValue("5"),
          memoryRequests: metricWithValue("6"),
          memoryAllocatableCapacity: metricWithValue("7"),
          memoryCapacity: metricWithValue("8"),
          podUsage: metricWithValue("9"),
          podAllocatableCapacity: noSeries,
          podCapacity: noSeries,
        }),
      }),
    );
    di.override(selectedNodeRoleForMetricsInjectable, () => ({
      value: computed(() => "worker" as const),
      set: vi.fn(),
      nodes: computed(() => [node("110", "100"), node("32", "30")] as never),
      hasMasterNodes: computed(() => false),
      hasWorkerNodes: computed(() => true),
    }));

    render(<ClusterPieCharts />);

    expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);
    expect(pieChartMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Pods",
        data: expect.objectContaining({ labels: ["Usage: 9", "Capacity: 130"] }),
      }),
    );
  });

  describe("overview style", () => {
    const setup = () => setupWith({ visible: () => ({ ...allMetrics, cpuLimits: metricWithValue("6") }) });

    it("shows the ring charts by default", () => {
      const { render } = setup();

      render(<ClusterPieCharts />);

      expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);
      expect(screen.queryByTestId("cluster-capacity-cards")).not.toBeInTheDocument();
    });

    it("shows capacity cards instead of the ring charts with the cards style", () => {
      const { state, render } = setup();

      state.overviewStyle = "cards";
      render(<ClusterPieCharts />);

      expect(screen.getByTestId("cluster-capacity-cards")).toBeInTheDocument();
      expect(screen.getByTestId("capacity-card-cpu-overcommit")).toHaveTextContent("Limits 2.0× Allocatable");
      expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();
    });

    it("switches between charts and cards while the overview is open", () => {
      const { state, render } = setup();

      render(<ClusterPieCharts />);

      act(() => {
        state.overviewStyle = "cards";
      });

      expect(screen.getByTestId("cluster-capacity-cards")).toBeInTheDocument();
      expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();

      act(() => {
        state.overviewStyle = "charts";
      });

      expect(screen.getAllByTestId("cluster-pie-chart")).toHaveLength(3);
      expect(screen.queryByTestId("cluster-capacity-cards")).not.toBeInTheDocument();
    });
  });
});
