/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import copyPasteMenuStateInjectable from "./state.injectable";

import type { CopyPasteMenuParams } from "./copy-paste-menu";

export type OpenCopyPasteMenu = (params: CopyPasteMenuParams) => void;

const openCopyPasteMenuInjectable = getInjectable({
  id: "open-copy-paste-menu",
  instantiate: (di): OpenCopyPasteMenu => {
    const state = di.inject(copyPasteMenuStateInjectable);

    return (params) => runInAction(() => state.set(params));
  },
});

export default openCopyPasteMenuInjectable;
