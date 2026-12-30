/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { preferenceItemInjectionToken } from "../../preference-item-injection-token";
import { AutoDetectPrometheus } from "./auto-detect-prometheus";

const autoDetectPrometheusPreferenceBlockInjectable = getInjectable({
  id: "auto-detect-prometheus-preference-item",

  instantiate: () => ({
    kind: "block" as const,
    id: "auto-detect-prometheus",
    parentId: "kubernetes-page",
    orderNumber: 50,
    Component: AutoDetectPrometheus,
  }),

  injectionToken: preferenceItemInjectionToken,
});

export default autoDetectPrometheusPreferenceBlockInjectable;
