/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { IComputedValue } from "mobx";

import type { ResourceMapRegistration } from "./registration";

/** A `resourceMaps` registration of an extension, once it is checked. */
export interface ExtensionResourceMap extends ResourceMapRegistration {
  /** Whether the extension that registered it is enabled for the cluster frame. */
  readonly enabled: IComputedValue<boolean>;
}

export const extensionResourceMapInjectionToken = getInjectionToken<ExtensionResourceMap>({
  id: "extension-resource-map-injection-token",
});
