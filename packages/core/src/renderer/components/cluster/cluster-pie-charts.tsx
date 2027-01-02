/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { Spinner } from "@freelensapp/spinner";
import { bytesToUnits, cssNames, object } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useRef } from "react";
import { getMetricLastPoints } from "../../../common/k8s-api/endpoints/metrics.api";
import overviewStyleInjectable from "../../../features/user-preferences/common/overview-style.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import { PieChart } from "../chart";
import { ClusterCapacityCards } from "./cluster-capacity-cards";
import clusterOverviewMetricsInjectable, { clusterOverviewResourceMetrics } from "./cluster-metrics.injectable";
import { ClusterMetricsServerCapacity } from "./cluster-metrics-server-capacity";
import styles from "./cluster-pie-charts.module.scss";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { Node } from "@freelensapp/kube-object";

import type { IComputedValue } from "mobx";
import type { ReactNode, RefObject } from "react";

import type { ClusterMetricData } from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { OverviewStylePreference } from "../../../features/user-preferences/common/preferences-helpers";
import type { LensTheme } from "../../themes/lens-theme";
import type { PieChartData } from "../chart";
import type { ClusterOverviewMetrics, ClusterOverviewResource } from "./cluster-metrics.injectable";
import type { SelectedNodeRoleForMetrics } from "./overview/selected-node-role-for-metrics.injectable";

function createLabels(rawLabelData: [string, number | undefined][]): string[] {
  return rawLabelData.map(([key, value]) => `${key}: ${value?.toFixed(2) || "N/A"}`);
}

const checkedBytesToUnits = (value: number | undefined) => (typeof value === "number" ? bytesToUnits(value) : "N/A");

interface Dependencies {
  selectedNodeRoleForMetrics: SelectedNodeRoleForMetrics;
  clusterOverviewMetrics: ClusterOverviewMetrics;
  activeTheme: IComputedValue<LensTheme>;
  overviewStyle: IComputedValue<OverviewStylePreference>;
}

const renderLimitWarning = () => (
  <div className="node-warning flex gap-4 items-center">
    <Icon material="info" />
    <p>Specified limits are higher than node capacity!</p>
  </div>
);

type LastPoints = Partial<Record<keyof ClusterMetricData, number>>;

/**
 * The ring of the usage of whole nodes. It is a part of the capacity, as it includes the system and the kubelet, which
 * what is allocatable leaves out; the rings of the requests and the limits are of the pods, which get what is allocatable.
 */
const nodeUsageSlices = (usage: number | undefined, capacity: number | undefined, allocatable: number) => [
  usage,
  usage ? (capacity ?? allocatable) - usage : 1,
];

const getLegendColors = (defaultColor: string, withUsage: boolean) => [
  ...(withUsage ? ["#c93dce"] : []),
  "#4caf50",
  "#00a7a0",
  "#032b4d",
  defaultColor,
];

const renderCpuChart = (defaultColor: string, lastPoints: LastPoints, withUsage: boolean) => {
  const { cpuUsage, cpuRequests, cpuAllocatableCapacity, cpuCapacity, cpuLimits } = lastPoints;

  if (typeof cpuAllocatableCapacity !== "number") {
    return null;
  }

  const cpuData: PieChartData = {
    datasets: [
      ...(withUsage
        ? [
            {
              data: nodeUsageSlices(cpuUsage, cpuCapacity, cpuAllocatableCapacity),
              backgroundColor: ["#c93dce", defaultColor],
              id: "cpuUsage",
              label: "Usage",
            },
          ]
        : []),
      {
        data: [cpuRequests, cpuRequests ? cpuAllocatableCapacity - cpuRequests : 1],
        backgroundColor: ["#4caf50", defaultColor],
        id: "cpuRequests",
        label: "Requests",
      },
      {
        data: [cpuLimits, Math.max(0, cpuAllocatableCapacity - (cpuLimits ?? cpuAllocatableCapacity))],
        backgroundColor: ["#00a7a0", defaultColor],
        id: "cpuLimits",
        label: "Limits",
      },
    ],
    labels: createLabels([
      ...(withUsage ? [["Usage", cpuUsage] as [string, number | undefined]] : []),
      ["Requests", cpuRequests],
      ["Limits", cpuLimits],
      ["Allocatable Capacity", cpuAllocatableCapacity],
      ["Capacity", cpuCapacity],
    ]),
  };

  return (
    <>
      <PieChart data={cpuData} title="CPU" legendColors={getLegendColors(defaultColor, withUsage)} />
      {(cpuLimits ?? cpuAllocatableCapacity) > cpuAllocatableCapacity && renderLimitWarning()}
    </>
  );
};

const renderMemoryChart = (defaultColor: string, lastPoints: LastPoints, withUsage: boolean) => {
  const { memoryUsage, memoryRequests, memoryAllocatableCapacity, memoryCapacity, memoryLimits } = lastPoints;

  if (typeof memoryAllocatableCapacity !== "number") {
    return null;
  }

  const memoryData: PieChartData = {
    datasets: [
      ...(withUsage
        ? [
            {
              data: nodeUsageSlices(memoryUsage, memoryCapacity, memoryAllocatableCapacity),
              backgroundColor: ["#c93dce", defaultColor],
              id: "memoryUsage",
              label: "Usage",
            },
          ]
        : []),
      {
        data: [memoryRequests, memoryRequests ? memoryAllocatableCapacity - memoryRequests : 1],
        backgroundColor: ["#4caf50", defaultColor],
        id: "memoryRequests",
        label: "Requests",
      },
      {
        data: [memoryLimits, Math.max(0, memoryAllocatableCapacity - (memoryLimits ?? memoryAllocatableCapacity))],
        backgroundColor: ["#00a7a0", defaultColor],
        id: "memoryLimits",
        label: "Limits",
      },
    ],
    labels: [
      ...(withUsage ? [`Usage: ${checkedBytesToUnits(memoryUsage)}`] : []),
      `Requests: ${checkedBytesToUnits(memoryRequests)}`,
      `Limits: ${checkedBytesToUnits(memoryLimits)}`,
      `Allocatable Capacity: ${bytesToUnits(memoryAllocatableCapacity)}`,
      `Capacity: ${checkedBytesToUnits(memoryCapacity)}`,
    ],
  };

  return (
    <>
      <PieChart data={memoryData} title="Memory" legendColors={getLegendColors(defaultColor, withUsage)} />
      {(memoryLimits ?? memoryAllocatableCapacity) > memoryAllocatableCapacity && renderLimitWarning()}
    </>
  );
};

const renderPodsChart = (defaultColor: string, lastPoints: LastPoints) => {
  const { podUsage, podAllocatableCapacity } = lastPoints;

  if (typeof podAllocatableCapacity !== "number") {
    return null;
  }

  const podsData: PieChartData = {
    datasets: [
      {
        data: [podUsage, podUsage ? podAllocatableCapacity - podUsage : 1],
        backgroundColor: ["#4caf50", defaultColor],
        id: "podUsage",
        label: "Usage",
        tooltipLabels: [(percent) => `Usage: ${percent}`, (percent) => `Available: ${percent}`],
      },
    ],
    labels: [`Usage: ${podUsage || 0}`, `Capacity: ${podAllocatableCapacity}`],
  };

  return <PieChart data={podsData} title="Pods" legendColors={["#4caf50", defaultColor]} />;
};

const chartOfResource: Record<
  ClusterOverviewResource,
  (defaultColor: string, lastPoints: LastPoints, withUsage: boolean) => ReactNode
> = {
  cpu: renderCpuChart,
  memory: renderMemoryChart,
  pods: renderPodsChart,
};

/**
 * One ring chart per resource, each drawn as soon as the metrics of its resource are in, with a spinner in its
 * place meanwhile.
 */
const renderCharts = (
  defaultColor: string,
  lastPoints: LastPoints,
  isWaiting: (resource: ClusterOverviewResource) => boolean,
  withUsage: boolean,
) => (
  <div className="flex justify-center grow shrink-0 basis-0 gap-2">
    {object.keys(chartOfResource).map((resource) => (
      <div
        key={resource}
        className={cssNames(styles.chart, "flex flex-col items-center grow shrink-0 basis-0", {
          "justify-center": isWaiting(resource),
        })}
      >
        {isWaiting(resource) ? <Spinner /> : chartOfResource[resource](defaultColor, lastPoints, withUsage)}
      </div>
    ))}
  </div>
);

const sumPods = (nodes: Node[], field: "capacity" | "allocatable") =>
  nodes.reduce((total, node) => total + (Number(node.status?.[field]?.pods) || 0), 0);

/**
 * Fills the pod capacity that the provider has no metric for, as the one for GKE system metrics, from the status of
 * the nodes the metrics are for: without it, the charts of CPU and memory would not show either.
 */
const withPodCapacityOfNodes = (
  lastPoints: Partial<Record<keyof ClusterMetricData, number>>,
  nodes: Node[],
): Partial<Record<keyof ClusterMetricData, number>> => ({
  ...lastPoints,
  podCapacity: lastPoints.podCapacity ?? sumPods(nodes, "capacity"),
  podAllocatableCapacity: lastPoints.podAllocatableCapacity ?? sumPods(nodes, "allocatable"),
});

interface RenderPointsOptions {
  defaultColor: string;
  overviewStyle: OverviewStylePreference;
  lastPoints: LastPoints;
  isWaiting: (resource: ClusterOverviewResource) => boolean;
  /**
   * Whether the usage of CPU and memory is fetched: without it they show the requests and the limits only.
   */
  withUsage?: boolean;
}

export const renderPoints = ({
  defaultColor,
  overviewStyle,
  lastPoints,
  isWaiting,
  withUsage = true,
}: RenderPointsOptions) =>
  overviewStyle === "cards" ? (
    <ClusterCapacityCards lastPoints={lastPoints} isWaiting={isWaiting} withUsage={withUsage} />
  ) : (
    renderCharts(defaultColor, lastPoints, isWaiting, withUsage)
  );

const renderContent = (
  defaultColor: string,
  overviewStyle: OverviewStylePreference,
  nodes: Node[],
  metrics: ClusterOverviewMetrics,
  isWithoutPrometheus: RefObject<boolean>,
) => {
  if (!nodes.length) {
    return (
      <div className={cssNames(styles.empty, "flex flex-col grow shrink-0 basis-0 items-center justify-center")}>
        <Icon material="info" />
        No Nodes Available.
      </div>
    );
  }

  const isWaiting = (resource: ClusterOverviewResource) => metrics.waitsFor(clusterOverviewResourceMetrics[resource]);
  const waiting = object.keys(clusterOverviewResourceMetrics).filter(isWaiting);

  const lastPoints = withPodCapacityOfNodes(getMetricLastPoints(metrics.visible.get()), nodes);
  const { memoryCapacity, cpuCapacity } = lastPoints;

  // Only when there are none at all: a resource whose part failed has no chart, and does not hide the others. The
  // capacity of the pods is no sign, as the nodes give it without Prometheus. Until the next refresh answers, it is
  // taken to be as the last one found it.
  if (memoryCapacity || cpuCapacity) {
    isWithoutPrometheus.current = false;
  } else if (!waiting.length) {
    isWithoutPrometheus.current = true;
  }

  if (isWithoutPrometheus.current) {
    return (
      <ClusterMetricsServerCapacity nodes={nodes}>
        {(points, isWaitingForPoints) =>
          renderPoints({ defaultColor, overviewStyle, lastPoints: points, isWaiting: isWaitingForPoints })
        }
      </ClusterMetricsServerCapacity>
    );
  }

  if (waiting.length === object.keys(clusterOverviewResourceMetrics).length) {
    return (
      <div className={cssNames(styles.empty, "flex justify-center items-center grow shrink-0 basis-0")}>
        <Spinner />
      </div>
    );
  }

  return renderPoints({ defaultColor, overviewStyle, lastPoints, isWaiting });
};

const NonInjectedClusterPieCharts = observer(
  ({ selectedNodeRoleForMetrics, clusterOverviewMetrics, activeTheme, overviewStyle }: Dependencies) => {
    const isWithoutPrometheus = useRef(false);

    return (
      <div className="flex">
        {renderContent(
          activeTheme.get().colors.pieChartDefaultColor,
          overviewStyle.get(),
          selectedNodeRoleForMetrics.nodes.get(),
          clusterOverviewMetrics,
          isWithoutPrometheus,
        )}
      </div>
    );
  },
);

export const ClusterPieCharts = withInjectables<Dependencies>(NonInjectedClusterPieCharts, {
  getProps: (di) => ({
    activeTheme: di.inject(activeThemeInjectable),
    clusterOverviewMetrics: di.inject(clusterOverviewMetricsInjectable),
    selectedNodeRoleForMetrics: di.inject(selectedNodeRoleForMetricsInjectable),
    overviewStyle: di.inject(overviewStyleInjectable),
  }),
});
