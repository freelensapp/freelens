/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observer } from "mobx-react";
import { MetricsDisabled } from "../../../resource-metrics/metrics-disabled";

import type { KubeObject } from "@freelensapp/kube-object";
import type { KubeObjectDetailMetrics } from "@freelensapp/metrics";

import type { IComputedValue } from "mobx";

import type { MetricsState } from "../../../../api/catalog/entity/metrics-state.injectable";

export interface DetailsMetricsContainerProps<K extends KubeObject> {
  metrics: IComputedValue<KubeObjectDetailMetrics<K>[]>;
  metricsState: IComputedValue<MetricsState>;
  object?: K;
}

function NonObservingDetailsMetricsContainer<K extends KubeObject>({
  metrics,
  metricsState,
  object,
}: DetailsMetricsContainerProps<K>) {
  if (!object) {
    return null;
  }

  if (metricsState.get() === "disabled") {
    return <MetricsDisabled />;
  }

  return (
    <>
      {metrics.get().map((metrics) => (
        <metrics.Component object={object} key={metrics.id} />
      ))}
    </>
  );
}

export const DetailsMetricsContainer = observer(NonObservingDetailsMetricsContainer);
