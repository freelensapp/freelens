/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { rootFrameChildComponentInjectionToken } from "@freelensapp/react-application";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { CopyPasteMenu } from "./copy-paste-menu";

const copyPasteMenuRootFrameChildComponentInjectable = getInjectable({
  id: "copy-paste-menu-root-frame-child-component",

  instantiate: () => ({
    id: "copy-paste-menu",
    shouldRender: computed(() => true),
    Component: CopyPasteMenu,
  }),

  injectionToken: rootFrameChildComponentInjectionToken,
});

export default copyPasteMenuRootFrameChildComponentInjectable;
