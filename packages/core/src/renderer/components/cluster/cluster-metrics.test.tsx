/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, screen } from "@testing-library/react";
import { computed, observable } from "mobx";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import activeThemeInjectable from "../../themes/active.injectable";
import { renderFor } from "../test-utils/renderFor";
import { ClusterMetrics } from "./cluster-metrics";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import selectedMetricsTimeRangeInjectable from "./overview/selected-metrics-time-range.injectable";
import selectedMetricsTypeInjectable from "./overview/selected-metrics-type.injectable";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { MetricData } from "../../../common/k8s-api/endpoints/metrics.api";
import type {
  ClusterMetricData,
  ClusterMetricKey,
} from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { ClusterOverviewMetrics } from "./cluster-metrics.injectable";

const barChartMock = vi.fn();
const switchersMock = vi.fn();

vi.mock("../chart", () => ({
  BarChart: (props: unknown) => {
    barChartMock(props);

    return <div data-testid="cluster-bar-chart" />;
  },
}));

vi.mock("@freelensapp/spinner", () => ({
  Spinner: () => <div data-testid="spinner" />,
}));

vi.mock("./cluster-no-metrics", () => ({
  ClusterNoMetrics: () => <div data-testid="no-metrics-message" />,
}));

vi.mock("./cluster-metric-switchers", () => ({
  ClusterMetricSwitchers: (props: unknown) => {
    switchersMock(props);

    return <div data-testid="cluster-switchers" />;
  },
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
 * The metrics of the overview as the chart reads them: what is shown for the selected time range, and which metrics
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

describe("ClusterMetrics", () => {
  beforeEach(() => {
    barChartMock.mockReset();
    switchersMock.mockReset();
  });

  const setupWith = (metrics: { visible: () => Partial<ClusterMetricData>; pending?: () => ClusterMetricKey[] }) => {
    const di = getDiForUnitTesting();
    const render = renderFor(di);

    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          value: computed(() => ({ duration: 300, customStart: undefined, customEnd: undefined })),
          timestamps: computed(() => ({ start: 10, end: 310, range: 300 })),
        }) as never,
    );
    di.override(clusterOverviewMetricsInjectable, () => fakeOverviewMetrics(metrics));
    di.override(selectedMetricsTypeInjectable, () => ({
      value: computed(() => "cpu" as const),
      set: vi.fn(),
    }));
    di.override(selectedNodeRoleForMetricsInjectable, () => ({
      value: computed(() => "worker" as const),
      set: vi.fn(),
      nodes: computed(() => [{ getName: () => "worker-1" }] as never),
      hasMasterNodes: computed(() => true),
      hasWorkerNodes: computed(() => true),
    }));

    return render;
  };

  it("shows a spinner while the metrics of the chart are still to come", () => {
    const render = setupWith({ visible: () => ({}), pending: () => ["cpuUsage", "cpuCapacity", "memoryUsage"] });

    render(<ClusterMetrics />);

    expect(screen.queryByTestId("cluster-bar-chart")).not.toBeInTheDocument();
    expect(screen.getByTestId("spinner")).toBeInTheDocument();
  });

  it("draws the chart as soon as its metrics are in, while the metrics of another resource are still to come", () => {
    const visible = observable.box<Partial<ClusterMetricData>>({}, { deep: false });
    const pending = observable.box<ClusterMetricKey[]>(["cpuUsage", "cpuCapacity", "memoryUsage", "memoryCapacity"]);
    const render = setupWith({ visible: () => visible.get(), pending: () => pending.get() });

    render(<ClusterMetrics />);

    act(() => {
      visible.set({ cpuUsage: metricWithValue("1"), cpuCapacity: metricWithValue("10") });
      pending.set(["memoryUsage", "memoryCapacity"]);
    });

    expect(screen.getByTestId("cluster-bar-chart")).toBeInTheDocument();
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
  });

  it("keeps the chart of the previous refresh while its metrics are asked again", () => {
    const render = setupWith({
      visible: () => ({ cpuUsage: metricWithValue("1"), cpuCapacity: metricWithValue("10") }),
      pending: () => ["cpuUsage", "cpuCapacity"],
    });

    render(<ClusterMetrics />);

    expect(screen.getByTestId("cluster-bar-chart")).toBeInTheDocument();
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
  });

  it("shows no chart and no spinner when the part of the chart failed", () => {
    const render = setupWith({ visible: () => ({ memoryUsage: metricWithValue("2") }) });

    render(<ClusterMetrics />);

    expect(screen.queryByTestId("cluster-bar-chart")).not.toBeInTheDocument();
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
    expect(screen.getByTestId("no-metrics-message")).toBeInTheDocument();
  });

  it("derives cpu and memory availability from the currently visible metrics", () => {
    const di = getDiForUnitTesting();
    const render = renderFor(di);

    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          value: computed(() => ({ duration: 300, customStart: undefined, customEnd: undefined })),
          timestamps: computed(() => ({ start: 10, end: 310, range: 300 })),
        }) as never,
    );
    di.override(clusterOverviewMetricsInjectable, () =>
      fakeOverviewMetrics({
        visible: () => ({
          cpuUsage: undefined,
          cpuCapacity: undefined,
          memoryUsage: metricWithValue("2"),
          memoryCapacity: metricWithValue("20"),
        }),
      }),
    );
    di.override(selectedMetricsTypeInjectable, () => ({
      value: computed(() => "memory" as const),
      set: vi.fn(),
    }));
    di.override(selectedNodeRoleForMetricsInjectable, () => ({
      value: computed(() => "worker" as const),
      set: vi.fn(),
      nodes: computed(() => [{ getName: () => "worker-1" }] as never),
      hasMasterNodes: computed(() => true),
      hasWorkerNodes: computed(() => true),
    }));

    render(<ClusterMetrics />);

    expect(switchersMock).toHaveBeenCalledWith(
      expect.objectContaining({
        hasCPUMetrics: false,
        hasMemoryMetrics: true,
      }),
    );
  });

  describe("overview style", () => {
    const setup = () => {
      const di = getDiForUnitTesting();
      const render = renderFor(di);

      di.override(activeThemeInjectable, () =>
        computed(() => ({ colors: { primary: "#112233", magenta: "#445566", textColorAccent: "#ffffff" } }) as never),
      );
      di.override(
        selectedMetricsTimeRangeInjectable,
        () =>
          ({
            value: computed(() => ({ duration: 300, customStart: undefined, customEnd: undefined })),
            timestamps: computed(() => ({ start: 10, end: 310, range: 300 })),
          }) as never,
      );
      di.override(clusterOverviewMetricsInjectable, () =>
        fakeOverviewMetrics({
          visible: () => ({
            cpuUsage: metricWithValue("1"),
            cpuRequests: metricWithValue("2"),
            cpuAllocatableCapacity: metricWithValue("3"),
            cpuCapacity: metricWithValue("4"),
            memoryUsage: metricWithValue("5"),
            memoryCapacity: metricWithValue("8"),
          }),
        }),
      );
      di.override(selectedMetricsTypeInjectable, () => ({
        value: computed(() => "cpu" as const),
        set: vi.fn(),
      }));
      di.override(selectedNodeRoleForMetricsInjectable, () => ({
        value: computed(() => "worker" as const),
        set: vi.fn(),
        nodes: computed(() => [{ getName: () => "worker-1" }] as never),
        hasMasterNodes: computed(() => true),
        hasWorkerNodes: computed(() => true),
      }));

      return { state: di.inject(userPreferencesStateInjectable), render };
    };

    const lastBarChartProps = () =>
      barChartMock.mock.calls.at(-1)?.[0] as {
        showLegend: boolean;
        data: { datasets: { id: string; type?: string; borderColor: string; borderDash?: number[]; data: unknown }[] };
      };

    it("draws the metric as a line in the accent of the theme, with requests and allocatable as dashed lines, with the cards style", () => {
      const { state, render } = setup();

      state.overviewStyle = "cards";
      render(<ClusterMetrics />);

      const { datasets } = lastBarChartProps().data;

      expect(datasets.map(({ id }) => id)).toEqual(["cpuworker", "cpuworker-requests", "cpuworker-allocatable"]);
      expect(datasets[0]).toMatchObject({ type: "line", borderColor: "#112233" });
      expect(datasets[1]).toMatchObject({
        borderColor: "#112233",
        borderDash: [5, 4],
        data: [
          { x: 10000, y: 2 },
          { x: 310000, y: 2 },
        ],
      });
      expect(datasets[2]).toMatchObject({ borderColor: "#ffffff", borderDash: [5, 4] });
      expect(lastBarChartProps().showLegend).toBe(true);
    });

    it("keeps the bars of today by default", () => {
      const { render } = setup();

      render(<ClusterMetrics />);

      const { datasets } = lastBarChartProps().data;

      expect(datasets).toHaveLength(1);
      expect(datasets[0]).toMatchObject({ id: "cpuworker", borderColor: "#00a7a0" });
      expect(datasets[0].type).toBeUndefined();
      expect(lastBarChartProps().showLegend).toBe(false);
    });

    it("switches between the line and the bars while the overview is open", () => {
      const { state, render } = setup();

      render(<ClusterMetrics />);

      act(() => {
        state.overviewStyle = "cards";
      });

      expect(lastBarChartProps().data.datasets).toHaveLength(3);

      act(() => {
        state.overviewStyle = "charts";
      });

      expect(lastBarChartProps().data.datasets).toHaveLength(1);
    });
  });
});
