/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import focusApplicationInjectable from "../../electron-app/features/focus-application.injectable";
import createFirstApplicationWindowInjectable from "./application-window/create-first-application-window.injectable";
import getCurrentApplicationWindowInjectable from "./application-window/get-current-application-window.injectable";
import splashWindowInjectable from "./splash-window/splash-window.injectable";

const showApplicationWindowInjectable = getInjectable({
  id: "show-application-window",

  instantiate: (di) => {
    const getApplicationWindow = di.inject(getCurrentApplicationWindowInjectable);
    const createFirstApplicationWindow = di.inject(createFirstApplicationWindowInjectable);
    const splashWindow = di.inject(splashWindowInjectable);
    const userPreferencesState = di.inject(userPreferencesStateInjectable);
    const focusApplication = di.inject(focusApplicationInjectable);

    return async () => {
      focusApplication();

      const applicationWindow = getApplicationWindow() ?? createFirstApplicationWindow();

      if (applicationWindow.isStarting) {
        applicationWindow.show();
        splashWindow.close();

        return;
      }

      const windowIsAlreadyBeingShown = [applicationWindow.isVisible, splashWindow.isStarting].some(Boolean);

      if (windowIsAlreadyBeingShown) {
        return;
      }

      if (userPreferencesState.showSplashScreen) {
        await splashWindow.start();
      }

      await applicationWindow.start();

      splashWindow.close();
    };
  },
});

export default showApplicationWindowInjectable;
