/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { computed } from "mobx";
import metricsStateInjectable from "./metrics-state.injectable";

import type { ClusterMetricsResourceType } from "../../../../common/cluster-types";

const enabledMetricsInjectable = getInjectable({
  id: "enabled-metrics",
  instantiate: (di, kind) => {
    const metricsState = di.inject(metricsStateInjectable, kind);

    return computed(() => metricsState.get() === "shown");
  },
  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, kind: ClusterMetricsResourceType) => kind,
  }),
});

export default enabledMetricsInjectable;
