/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { clusterFrameChildComponentInjectionToken } from "@freelensapp/react-application";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { CopyPasteMenu } from "./copy-paste-menu";

const copyPasteMenuClusterFrameChildComponentInjectable = getInjectable({
  id: "copy-paste-menu-cluster-frame-child-component",

  instantiate: () => ({
    id: "copy-paste-menu",
    shouldRender: computed(() => true),
    Component: CopyPasteMenu,
  }),

  injectionToken: clusterFrameChildComponentInjectionToken,
});

export default copyPasteMenuClusterFrameChildComponentInjectable;
