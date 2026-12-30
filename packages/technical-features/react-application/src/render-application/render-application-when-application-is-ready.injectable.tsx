/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterApplicationIsLoadedInjectionToken } from "@freelensapp/application";
import { getInjectable } from "@ogre-tools/injectable";
import { ReactApplication } from "../react-application/react-application";
import renderInjectable from "./render.injectable";

export const renderApplicationWhenApplicationIsReadyInjectable = getInjectable({
  id: "render-application-when-application-is-ready",

  instantiate: (di) => {
    const render = di.inject(renderInjectable);

    return {
      run: () => {
        render(<ReactApplication di={di} />);
      },
    };
  },

  injectionToken: afterApplicationIsLoadedInjectionToken,
});
