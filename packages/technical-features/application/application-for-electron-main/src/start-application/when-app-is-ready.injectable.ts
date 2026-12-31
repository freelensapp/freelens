/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import electronAppInjectable from "../electron/electron-app.injectable";

const whenAppIsReadyInjectable = getInjectable({
  id: "when-app-is-ready",

  instantiate: (di) => {
    const electronApp = di.inject(electronAppInjectable);

    return () => electronApp.whenReady();
  },
});

export default whenAppIsReadyInjectable;
