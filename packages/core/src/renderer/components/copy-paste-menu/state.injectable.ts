/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { observable } from "mobx";

import type { CopyPasteMenuParams } from "./copy-paste-menu";

const copyPasteMenuStateInjectable = getInjectable({
  id: "copy-paste-menu-state",
  instantiate: () => observable.box<CopyPasteMenuParams | undefined>(undefined, { deep: false }),
});

export default copyPasteMenuStateInjectable;
