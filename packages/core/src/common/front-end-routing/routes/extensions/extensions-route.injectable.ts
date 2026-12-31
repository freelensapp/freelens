/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { frontEndRouteInjectionToken } from "../../front-end-route-injection-token";

import type { Route } from "../../front-end-route-injection-token";

export const extensionsTabs = ["installed", "marketplace"] as const;

export type ExtensionsTab = (typeof extensionsTabs)[number];

export const isExtensionsTab = (value: unknown): value is ExtensionsTab =>
  extensionsTabs.includes(value as ExtensionsTab);

export interface ExtensionsPathParameters {
  tab?: ExtensionsTab;
}

const extensionsRouteInjectable = getInjectable({
  id: "extensions-route",

  instantiate: (): Route<ExtensionsPathParameters> => ({
    path: "/extensions/:tab?",
    clusterFrame: false,
    isEnabled: computed(() => true),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default extensionsRouteInjectable;
