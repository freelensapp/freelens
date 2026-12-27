/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { TabKind } from "../dock/store";
import extensionDockTabKindsInjectable from "./extension-dock-tab-kinds.injectable";

import type { DockTab } from "../dock/store";
import type { ExtensionDockTabKind } from "./extension-dock-tab-kind-injection-token";

/**
 * The kind of a tab of an extension; none while the extension is not loaded, is disabled or no longer registers it.
 */
const findExtensionDockTabKindInjectable = getInjectable({
  id: "find-extension-dock-tab-kind",

  instantiate: (di) => {
    const kinds = di.inject(extensionDockTabKindsInjectable);

    return (tab: DockTab): ExtensionDockTabKind | undefined =>
      tab.kind === TabKind.EXTENSION
        ? kinds.get().find(({ extensionId, id }) => extensionId === tab.extensionId && id === tab.registrationId)
        : undefined;
  },
});

export default findExtensionDockTabKindInjectable;
