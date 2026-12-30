/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./job-details.scss";

import { Job } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { formatDuration } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import { Badge, BadgeBoolean } from "../badge";
import { DrawerItem } from "../drawer";
import { DurationAbsoluteTimestamp } from "../events";
import { KubeObjectConditionsDrawer } from "../kube-object-conditions";
import { PodDetailsAffinities } from "../workloads-pods/pod-details-affinities";
import { PodDetailsList } from "../workloads-pods/pod-details-list";
import { PodDetailsStatuses } from "../workloads-pods/pod-details-statuses";
import { PodDetailsTolerations } from "../workloads-pods/pod-details-tolerations";
import { PodDetailsTopologySpreadConstraints } from "../workloads-pods/pod-details-topology-spread-constraints";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { formatBackoffLimit, getStatusClass, getStatusText } from "./jobs";
import jobStoreInjectable from "./store.injectable";

import type { JobStatus, PodFailurePolicyRule, SuccessPolicyRule } from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";

import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { KubeObjectDetailsProps } from "../kube-object-details";
import type { PodStore } from "../workloads-pods/store";
import type { JobStore } from "./store";

function describePodFailurePolicyRule({ onExitCodes, onPodConditions }: PodFailurePolicyRule): string {
  const requirements: string[] = [];

  if (onExitCodes) {
    const operator = onExitCodes.operator === "NotIn" ? "not in" : "in";
    const container = onExitCodes.containerName ? ` of container ${onExitCodes.containerName}` : "";

    requirements.push(`exit code${container} ${operator} ${onExitCodes.values.join(", ")}`);
  }

  if (onPodConditions?.length) {
    requirements.push(`pod condition ${onPodConditions.map(({ type, status }) => `${type}=${status}`).join(" or ")}`);
  }

  return requirements.join(", ");
}

function describeSuccessPolicyRule({ succeededIndexes, succeededCount }: SuccessPolicyRule): string {
  const requirements: string[] = [];

  if (succeededIndexes !== undefined) {
    requirements.push(`succeeded indexes ${succeededIndexes}`);
  }

  if (succeededCount !== undefined) {
    requirements.push(`succeeded count ${succeededCount}`);
  }

  return requirements.join(", ");
}

function describePodsStatuses(status: JobStatus | undefined): string {
  const active =
    status?.ready === undefined
      ? `${status?.active ?? 0} Active`
      : `${status?.active ?? 0} Active (${status.ready} Ready)`;
  const statuses = [active, `${status?.succeeded ?? 0} Succeeded`, `${status?.failed ?? 0} Failed`];

  if (status?.terminating !== undefined) {
    statuses.push(`${status.terminating} Terminating`);
  }

  return statuses.join(" / ");
}

export interface JobDetailsProps extends KubeObjectDetailsProps<Job> {}

interface Dependencies {
  subscribeStores: SubscribeStores;
  podStore: PodStore;
  jobStore: JobStore;
  logger: Logger;
}

@observer
class NonInjectedJobDetails extends React.Component<JobDetailsProps & Dependencies> {
  private readonly disposers: (() => void)[] = [];

  componentDidMount() {
    this.disposers.push(this.props.subscribeStores([this.props.podStore]));
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  render() {
    const { object: job, jobStore, logger } = this.props;

    if (!job) {
      return null;
    }

    if (!(job instanceof Job)) {
      logger.error("[JobDetails]: passed object that is not an instanceof Job", job);

      return null;
    }

    const selectors = job.getSelectors();
    const nodeSelector = job.getNodeSelectors();
    const childPods = jobStore.getChildPods(job);
    const podFailurePolicyRules = job.spec.podFailurePolicy?.rules ?? [];
    const successPolicyRules = job.spec.successPolicy?.rules ?? [];

    return (
      <div className="JobDetails">
        {selectors.length > 0 && (
          <DrawerItem name="Selector" labelsOnly>
            {selectors.map((label) => (
              <Badge key={label} label={label} />
            ))}
          </DrawerItem>
        )}
        {nodeSelector.length > 0 && (
          <DrawerItem name="Node Selector">
            {nodeSelector.map((label) => (
              <Badge key={label} label={label} />
            ))}
          </DrawerItem>
        )}
        <DrawerItem name="Status">
          <Badge className={getStatusClass(job)} label={getStatusText(job)} tooltip={getStatusText(job)} />
        </DrawerItem>
        <DrawerItem name="Parallelism">{job.getParallelism()}</DrawerItem>
        <DrawerItem name="Completions">{job.getDesiredCompletions()}</DrawerItem>
        <DrawerItem name="Completion Mode" hidden={!job.spec.completionMode}>
          {job.spec.completionMode}
        </DrawerItem>
        <DrawerItem name="Resumed">
          <BadgeBoolean value={!job.spec.suspend} />
        </DrawerItem>
        <DrawerItem name="Backoff Limit" hidden={job.spec.backoffLimit === undefined}>
          {formatBackoffLimit(job.spec.backoffLimit ?? 0)}
        </DrawerItem>
        <DrawerItem name="Backoff Limit Per Index" hidden={job.spec.backoffLimitPerIndex === undefined}>
          {job.spec.backoffLimitPerIndex}
        </DrawerItem>
        <DrawerItem name="Max Failed Indexes" hidden={job.spec.maxFailedIndexes === undefined}>
          {job.spec.maxFailedIndexes}
        </DrawerItem>
        <DrawerItem name="Pod Failure Policy" hidden={podFailurePolicyRules.length === 0}>
          {podFailurePolicyRules.map((rule, index) => (
            <div key={index} className="flex items-center gap-2">
              <Badge label={rule.action} />
              <span>{describePodFailurePolicyRule(rule)}</span>
            </div>
          ))}
        </DrawerItem>
        <DrawerItem name="Success Policy" hidden={successPolicyRules.length === 0}>
          {successPolicyRules.map((rule, index) => (
            <div key={index}>{describeSuccessPolicyRule(rule)}</div>
          ))}
        </DrawerItem>
        <DrawerItem name="Pod Replacement Policy" hidden={!job.spec.podReplacementPolicy}>
          {job.spec.podReplacementPolicy}
        </DrawerItem>
        <DrawerItem name="Managed By" hidden={!job.spec.managedBy}>
          {job.spec.managedBy}
        </DrawerItem>
        <DrawerItem name="TTL Seconds After Finished" hidden={job.spec.ttlSecondsAfterFinished === undefined}>
          {formatDuration((job.spec.ttlSecondsAfterFinished ?? 0) * 1000, false)}
        </DrawerItem>
        <DrawerItem name="Start Time" hidden={!job.status?.startTime}>
          <DurationAbsoluteTimestamp timestamp={job.status?.startTime} />
        </DrawerItem>
        <DrawerItem name="Completed At" hidden={!job.status?.completionTime}>
          <DurationAbsoluteTimestamp timestamp={job.status?.completionTime} />
        </DrawerItem>
        <DrawerItem name="Duration" hidden={!job.status?.startTime || !job.status?.completionTime}>
          {formatDuration(job.getJobDuration())}
        </DrawerItem>
        <DrawerItem name="Active Deadline Seconds" hidden={!job.spec.activeDeadlineSeconds}>
          {formatDuration((job.spec.activeDeadlineSeconds ?? 0) * 1000, false)}
        </DrawerItem>
        <DrawerItem name="Pods Statuses">{describePodsStatuses(job.status)}</DrawerItem>
        <DrawerItem name="Completed Indexes" hidden={!job.status?.completedIndexes}>
          {job.status?.completedIndexes}
        </DrawerItem>
        <DrawerItem name="Failed Indexes" hidden={!job.status?.failedIndexes}>
          {job.status?.failedIndexes}
        </DrawerItem>
        <PodDetailsTolerations workload={job} />
        <PodDetailsAffinities workload={job} />
        <PodDetailsTopologySpreadConstraints workload={job} />
        <DrawerItem name="Pod Status" className="pod-status">
          <PodDetailsStatuses pods={childPods} />
        </DrawerItem>
        <KubeObjectConditionsDrawer object={job} />
        <PodDetailsList pods={childPods} owner={job} />
      </div>
    );
  }
}

export const JobDetails = withInjectables<Dependencies, JobDetailsProps>(NonInjectedJobDetails, {
  getProps: (di, props) => ({
    ...props,
    subscribeStores: di.inject(subscribeStoresInjectable),
    podStore: di.inject(podStoreInjectable),
    jobStore: di.inject(jobStoreInjectable),
    logger: di.inject(loggerInjectionToken),
  }),
});
