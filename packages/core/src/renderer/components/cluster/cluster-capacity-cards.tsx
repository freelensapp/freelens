/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Spinner } from "@freelensapp/spinner";
import { bytesToUnits } from "@freelensapp/utilities";
import { CapacityCard } from "../overview-cards";
import styles from "./cluster-capacity-cards.module.scss";

import type { ClusterMetricData } from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { CapacityCardProps } from "../overview-cards";
import type { ClusterOverviewResource } from "./cluster-metrics.injectable";

export type ClusterLastPoints = Partial<Record<keyof ClusterMetricData, number>>;

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

type ResourceCard = { resource: ClusterOverviewResource; card: CapacityCardProps | undefined };

// The usage of CPU and memory is the one of the whole nodes, with the system and the kubelet, which what is allocatable
// leaves out, so it is a part of the capacity. The requests and the limits are of the pods, which get what is allocatable.
const getCapacityCards = (points: ClusterLastPoints): ResourceCard[] => [
  {
    resource: "cpu",
    card:
      isNumber(points.cpuAllocatableCapacity) && isNumber(points.cpuUsage)
        ? {
            title: "CPU",
            usage: points.cpuUsage,
            requests: points.cpuRequests,
            limits: points.cpuLimits,
            allocatable: points.cpuAllocatableCapacity,
            capacity: points.cpuCapacity,
            usageOf: "capacity",
            format: (value) => `${value.toFixed(2)} cores`,
            formatHeadline: (value) => value.toFixed(2),
          }
        : undefined,
  },
  {
    resource: "memory",
    card:
      isNumber(points.memoryAllocatableCapacity) && isNumber(points.memoryUsage)
        ? {
            title: "Memory",
            usage: points.memoryUsage,
            requests: points.memoryRequests,
            limits: points.memoryLimits,
            allocatable: points.memoryAllocatableCapacity,
            capacity: points.memoryCapacity,
            usageOf: "capacity",
            format: (value) => bytesToUnits(value),
          }
        : undefined,
  },
  {
    resource: "pods",
    card:
      isNumber(points.podAllocatableCapacity) && isNumber(points.podUsage)
        ? {
            title: "Pods",
            usage: points.podUsage,
            allocatable: points.podAllocatableCapacity,
            capacity: points.podCapacity,
            format: (value) => `${Math.round(value)} pods`,
            formatHeadline: (value) => `${Math.round(value)}`,
            labels: { usage: "Running" },
          }
        : undefined,
  },
];

/**
 * The requests take the place of the usage, as the headline of the card, when the usage is not fetched.
 */
const withRequestsAsUsage = (points: ClusterLastPoints): ResourceCard[] =>
  getCapacityCards({ ...points, cpuUsage: points.cpuRequests, memoryUsage: points.memoryRequests }).map(
    ({ resource, card }) => ({
      resource,
      card:
        card && resource !== "pods"
          ? { ...card, requests: undefined, usageOf: "allocatable", labels: { usage: "Requests" } }
          : card,
    }),
  );

export interface ClusterCapacityCardsProps {
  lastPoints: ClusterLastPoints;
  /**
   * Whether the metrics of a resource are still to come: its card is a spinner meanwhile.
   */
  isWaiting?: (resource: ClusterOverviewResource) => boolean;
  /**
   * Whether the usage of CPU and memory is fetched. Without it, their cards are about the requests.
   */
  withUsage?: boolean;
}

/**
 * One card per resource of the cluster, CPU, memory and pods, with its usage, requests and limits. A resource
 * without metrics has no card.
 */
export const ClusterCapacityCards = ({
  lastPoints,
  isWaiting = () => false,
  withUsage = true,
}: ClusterCapacityCardsProps) => (
  <div className={styles.cards} data-testid="cluster-capacity-cards">
    {(withUsage ? getCapacityCards : withRequestsAsUsage)(lastPoints).map(({ resource, card }) => {
      if (isWaiting(resource)) {
        return (
          <div key={resource} className={styles.waiting} data-testid={`capacity-card-${resource}-waiting`}>
            <Spinner />
          </div>
        );
      }

      return (
        card && <CapacityCard key={card.title} {...card} data-testid={`capacity-card-${card.title.toLowerCase()}`} />
      );
    })}
  </div>
);
