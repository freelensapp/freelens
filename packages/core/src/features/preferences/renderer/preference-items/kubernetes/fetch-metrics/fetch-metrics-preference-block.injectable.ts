/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { preferenceItemInjectionToken } from "../../preference-item-injection-token";
import { FetchMetrics } from "./fetch-metrics";

const fetchMetricsPreferenceBlockInjectable = getInjectable({
  id: "fetch-metrics-preference-item",

  instantiate: () => ({
    kind: "block" as const,
    id: "fetch-metrics",
    parentId: "kubernetes-page",
    orderNumber: 45,
    Component: FetchMetrics,
  }),

  injectionToken: preferenceItemInjectionToken,
});

export default fetchMetricsPreferenceBlockInjectable;
