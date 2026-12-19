/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { observable } from "mobx";

/**
 * Whether main has loaded the installed extensions from the disk since the
 * application started, as main last told this frame.
 */
const extensionsAreLoadedInjectable = getInjectable({
  id: "extensions-are-loaded",
  instantiate: () => observable.box(false),
});

export default extensionsAreLoadedInjectable;
