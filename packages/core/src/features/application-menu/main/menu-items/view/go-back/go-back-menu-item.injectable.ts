/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import windowHistoryInjectable from "../../../../../navigation/scoped-history/main/window-history.injectable";
import applicationMenuItemInjectionToken from "../../application-menu-item-injection-token";

const goBackMenuItemInjectable = getInjectable({
  id: "go-back-menu-item",

  instantiate: (di) => {
    const windowHistory = di.inject(windowHistoryInjectable);

    return {
      kind: "clickable-menu-item" as const,
      parentId: "view",
      id: "go-back",
      orderNumber: 40,
      label: "Back",
      keyboardShortcut: "CmdOrCtrl+[",
      isEnabled: windowHistory.canGoBack,

      // Moves within the cluster shown, or within the pages of the root frame
      // when no cluster is shown, never into another cluster.
      onClick: () => windowHistory.traverse("back"),
    };
  },

  injectionToken: applicationMenuItemInjectionToken,
});

export default goBackMenuItemInjectable;
