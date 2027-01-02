/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, screen } from "@testing-library/react";
import { computed } from "mobx";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import activeThemeInjectable from "../../themes/active.injectable";
import { renderFor } from "../test-utils/renderFor";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import { ClusterPieCharts } from "./cluster-pie-charts";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { MetricData } from "../../../common/k8s-api/endpoints/metrics.api";
import type {
  ClusterMetricData,
  ClusterMetricKey,
} from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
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

  it("shows that there are no metrics when no resource has any", () => {
    const { render } = setupWith({ visible: () => ({}) });

    render(<ClusterPieCharts />);

    expect(screen.queryByTestId("cluster-pie-chart")).not.toBeInTheDocument();
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
    expect(screen.getByTestId("no-metrics-message")).toBeInTheDocument();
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
