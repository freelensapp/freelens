/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { WorkloadsMap } from "../../workloads-map";
import { workloadOverviewDetailInjectionToken } from "../workload-overview-detail-injection-token";

const workloadsMapInjectable = getInjectable({
  id: "workloads-map",

  instantiate: () => ({
    Component: WorkloadsMap,
    enabled: computed(() => true),
    orderNumber: 100,
  }),

  injectionToken: workloadOverviewDetailInjectionToken,
});

export default workloadsMapInjectable;
