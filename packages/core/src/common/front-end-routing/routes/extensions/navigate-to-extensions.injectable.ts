/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { navigateToRouteInjectionToken } from "../../navigate-to-route-injection-token";
import extensionsRouteInjectable from "./extensions-route.injectable";

import type { ExtensionsTab } from "./extensions-route.injectable";

export interface NavigateToExtensionsOptions {
  withoutAffectingBackButton?: boolean;
}

/**
 * Without a tab, the page opens on the tab it was left on.
 */
export type NavigateToExtensions = (tab?: ExtensionsTab, options?: NavigateToExtensionsOptions) => void;

const navigateToExtensionsInjectable = getInjectable({
  id: "navigate-to-extensions",

  instantiate: (di): NavigateToExtensions => {
    const navigateToRoute = di.inject(navigateToRouteInjectionToken);
    const route = di.inject(extensionsRouteInjectable);

    return (tab, options) => navigateToRoute(route, { ...options, parameters: { tab } });
  },
});

export default navigateToExtensionsInjectable;
