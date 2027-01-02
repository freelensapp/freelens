/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { computed } from "mobx";
import currentKubeObjectInDetailsInjectable from "../../../components/kube-object-details/current-kube-object-in-details.injectable";
import metricsStateInjectable from "./metrics-state.injectable";

import type { ClusterMetricsResourceType } from "../../../../common/cluster-types";

const metricsDetailsComponentEnabledInjectable = getInjectable({
  id: "metrics-details-component-enabled",
  instantiate: (di, kind) => {
    const metricsState = di.inject(metricsStateInjectable, kind);
    const currentKubeObjectInDetails = di.inject(currentKubeObjectInDetailsInjectable);

    return computed(() => {
      const current = currentKubeObjectInDetails.value.get();

      if (!current?.object) {
        return false;
      }

      return metricsState.get() !== "hidden" && current.object.kind == kind;
    });
  },
  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, kind: ClusterMetricsResourceType) => kind,
  }),
});

export default metricsDetailsComponentEnabledInjectable;
