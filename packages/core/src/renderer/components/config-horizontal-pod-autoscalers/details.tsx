/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./details.scss";

import { HorizontalPodAutoscaler } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { Link } from "@freelensapp/routing";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import { DrawerItem, DrawerTitle } from "../drawer";
import getDetailsUrlInjectable from "../kube-detail-params/get-details-url.injectable";
import { KubeObjectConditionsDrawer } from "../kube-object-conditions";
import { Table, TableCell, TableHead, TableRow } from "../table";
import { getMetricName } from "./get-metric-name";
import getHorizontalPodAutoscalerMetrics from "./get-metrics.injectable";

import type {
  HorizontalPodAutoscalerMetricSpec,
  HorizontalPodAutoscalerMetricTarget,
  HorizontalPodAutoscalerSpec,
} from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { GetDetailsUrl } from "../kube-detail-params/get-details-url.injectable";
import type { KubeObjectDetailsProps } from "../kube-object-details";

type HorizontalPodAutoscalerScalingRules = NonNullable<NonNullable<HorizontalPodAutoscalerSpec["behavior"]>["scaleUp"]>;

export interface HpaDetailsProps extends KubeObjectDetailsProps<HorizontalPodAutoscaler> {}

interface Dependencies {
  apiManager: ApiManager;
  logger: Logger;
  getDetailsUrl: GetDetailsUrl;
  getMetrics: (hpa: HorizontalPodAutoscaler) => string[];
}

@observer
class NonInjectedHorizontalPodAutoscalerDetails extends React.Component<HpaDetailsProps & Dependencies> {
  private renderTargetLink(target: HorizontalPodAutoscalerMetricTarget | undefined) {
    if (!target) {
      return null;
    }

    const { object: hpa, apiManager, getDetailsUrl } = this.props;
    const { kind, name } = target;
    const objectUrl = getDetailsUrl(apiManager.lookupApiLink(target, hpa));

    return (
      <>
        on
        <Link to={objectUrl}>{`${kind}/${name}`}</Link>
      </>
    );
  }

  renderMetrics() {
    const { object: hpa } = this.props;

    const renderName = (metric: HorizontalPodAutoscalerMetricSpec) => {
      const metricName = getMetricName(metric);

      switch (metric?.type) {
        case "ContainerResource":

        // fallthrough
        case "Resource": {
          const metricSpec = metric.resource ?? metric.containerResource;

          return `Resource ${metricSpec.name} on Pods`;
        }
        case "Pods":
          return `${metricName ?? ""} on Pods`;

        case "Object": {
          return (
            <>
              {metricName} {this.renderTargetLink(metric.object?.describedObject)}
            </>
          );
        }
        case "External":
          return `${metricName ?? ""} on ${JSON.stringify(metric.external.metricSelector ?? metric.external.metric?.selector)}`;
        default:
          return hpa.spec?.targetCPUUtilizationPercentage ? "CPU Utilization percentage" : "unknown";
      }
    };

    return (
      <Table data-testid="hpa-metrics">
        <TableHead flat>
          <TableCell className="name">Name</TableCell>
          <TableCell className="metrics">Current / Target</TableCell>
        </TableHead>
        {this.props.getMetrics(hpa).map((metrics, index) => (
          <TableRow key={index}>
            <TableCell className="name">{renderName(hpa.getMetrics()[index])}</TableCell>
            <TableCell className="metrics">{metrics}</TableCell>
          </TableRow>
        ))}
      </Table>
    );
  }

  renderScalingRules(title: string, testId: string, rules: HorizontalPodAutoscalerScalingRules | undefined) {
    if (!rules) {
      return null;
    }

    const { stabilizationWindowSeconds, selectPolicy, tolerance, policies = [] } = rules;

    return (
      <div data-testid={testId}>
        <DrawerTitle size="sub-title">{title}</DrawerTitle>
        <DrawerItem name="Stabilization Window" hidden={stabilizationWindowSeconds === undefined}>
          {`${stabilizationWindowSeconds}s`}
        </DrawerItem>
        <DrawerItem name="Select Policy" hidden={selectPolicy === undefined}>
          {selectPolicy}
        </DrawerItem>
        <DrawerItem name="Tolerance" hidden={tolerance === undefined}>
          {tolerance}
        </DrawerItem>
        {policies.length > 0 && (
          <div className="policies" data-testid={`${testId}-policies`}>
            <Table>
              <TableHead flat>
                <TableCell className="type">Type</TableCell>
                <TableCell className="value">Value</TableCell>
                <TableCell className="period">Period</TableCell>
              </TableHead>
              {policies.map(({ type, value, periodSeconds }, index) => (
                <TableRow key={index}>
                  <TableCell className="type">{type}</TableCell>
                  <TableCell className="value">{value}</TableCell>
                  <TableCell className="period">{`${periodSeconds}s`}</TableCell>
                </TableRow>
              ))}
            </Table>
          </div>
        )}
      </div>
    );
  }

  renderBehavior() {
    const { scaleUp, scaleDown } = this.props.object.spec.behavior ?? {};

    if (!scaleUp && !scaleDown) {
      return null;
    }

    return (
      <div data-testid="hpa-behavior">
        <DrawerTitle>Behavior</DrawerTitle>
        {this.renderScalingRules("Scale Up", "hpa-behavior-scale-up", scaleUp)}
        {this.renderScalingRules("Scale Down", "hpa-behavior-scale-down", scaleDown)}
      </div>
    );
  }

  render() {
    const { object: hpa, apiManager, getDetailsUrl, logger } = this.props;

    if (!hpa) {
      return null;
    }

    if (!(hpa instanceof HorizontalPodAutoscaler)) {
      logger.error("[HpaDetails]: passed object that is not an instanceof HorizontalPodAutoscaler", hpa);

      return null;
    }

    const { scaleTargetRef } = hpa.spec;

    return (
      <div className="HpaDetails">
        <DrawerItem name="Reference">
          {scaleTargetRef && (
            <Link to={getDetailsUrl(apiManager.lookupApiLink(scaleTargetRef, hpa))}>
              {scaleTargetRef.kind}/{scaleTargetRef.name}
            </Link>
          )}
        </DrawerItem>

        <DrawerItem name="Min Pods">{hpa.getMinPods()}</DrawerItem>
        <DrawerItem name="Max Pods">{hpa.getMaxPods()}</DrawerItem>
        <DrawerItem name="Replicas">{hpa.getReplicas()}</DrawerItem>
        <KubeObjectConditionsDrawer object={hpa} />

        {(hpa.getMetrics().length !== 0 || hpa.spec?.targetCPUUtilizationPercentage) && (
          <>
            <DrawerTitle>Metrics</DrawerTitle>
            <div className="metrics">{this.renderMetrics()}</div>
          </>
        )}

        {this.renderBehavior()}
      </div>
    );
  }
}

export const HorizontalPodAutoscalerDetails = withInjectables<Dependencies, HpaDetailsProps>(
  NonInjectedHorizontalPodAutoscalerDetails,
  {
    getProps: (di, props) => ({
      ...props,
      apiManager: di.inject(apiManagerInjectable),
      getDetailsUrl: di.inject(getDetailsUrlInjectable),
      logger: di.inject(loggerInjectionToken),
      getMetrics: di.inject(getHorizontalPodAutoscalerMetrics),
    }),
  },
);
