/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import metricsDetailsComponentEnabledInjectable from "../../../../api/catalog/entity/metrics-details-component-enabled.injectable";
import metricsStateInjectable from "../../../../api/catalog/entity/metrics-state.injectable";
import { DetailsMetricsContainer } from "./details-metrics-container";

import type { KubeObject } from "@freelensapp/kube-object";
import type { KubeObjectDetailMetrics } from "@freelensapp/metrics";

import type { InjectionToken } from "@ogre-tools/injectable";

import type { ClusterMetricsResourceType } from "../../../../../common/cluster-types";
import type { KubeObjectDetailsProps } from "../../kube-object-details";
import type { KubeObjectDetailItem } from "../kube-object-detail-item-injection-token";

export type GetMetricsKubeObjectDetailItem = <K extends KubeObject>(
  token: InjectionToken<KubeObjectDetailMetrics<K>, void>,
  metricResourceType: ClusterMetricsResourceType,
) => KubeObjectDetailItem;

export const getMetricsKubeObjectDetailItemInjectable = getInjectable({
  id: "get-metrics-kube-object-detail-item",
  instantiate: (di): GetMetricsKubeObjectDetailItem => {
    const computedInjectedMany = di.inject(computedInjectManyInjectionToken);

    return <K extends KubeObject>(
      token: InjectionToken<KubeObjectDetailMetrics<K>, void>,
      metricResourceType: ClusterMetricsResourceType,
    ) => {
      const metrics = computedInjectedMany(token);
      const metricsState = di.inject(metricsStateInjectable, metricResourceType);
      const Component = (props: KubeObjectDetailsProps<K>) => (
        <DetailsMetricsContainer<K> metrics={metrics} metricsState={metricsState} {...props} />
      );

      return {
        Component,
        enabled: di.inject(metricsDetailsComponentEnabledInjectable, metricResourceType),
        orderNumber: -1,
      };
    };
  },
});
