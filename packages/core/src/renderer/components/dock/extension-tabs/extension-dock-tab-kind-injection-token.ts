/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { IComputedValue } from "mobx";

import type { DockTabRegistration } from "./dock-tab-registration";

export interface ExtensionDockTabKind extends DockTabRegistration {
  /** The `sanitizedExtensionId` of the extension. */
  extensionId: string;
  extensionName: string;
  /** Whether the extension is enabled for the cluster frame, and the kind by its registration. */
  enabled: IComputedValue<boolean>;
}

export const extensionDockTabKindInjectionToken = getInjectionToken<ExtensionDockTabKind>({
  id: "extension-dock-tab-kind-injection-token",
});
