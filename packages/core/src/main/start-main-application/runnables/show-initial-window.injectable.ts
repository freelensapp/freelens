/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterApplicationIsLoadedInjectionToken } from "@freelensapp/application";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import shouldStartHiddenInjectable from "../../electron-app/features/should-start-hidden.injectable";
import openDeepLinkInjectable from "../../protocol-handler/lens-protocol-router-main/open-deep-link-for-url/open-deep-link.injectable";
import commandLineArgumentsInjectable from "../../utils/command-line-arguments.injectable";
import createFirstApplicationWindowInjectable from "../lens-window/application-window/create-first-application-window.injectable";
import initialWindowIsDecidedInjectable from "../lens-window/initial-window-is-decided.injectable";
import splashWindowInjectable from "../lens-window/splash-window/splash-window.injectable";

const getDeepLinkUrl = (commandLineArguments: string[]) =>
  commandLineArguments.map((arg) => arg.toLowerCase()).find((arg) => arg.startsWith("freelens://"));

const showInitialWindowInjectable = getInjectable({
  id: "show-initial-window",
  instantiate: (di) => ({
    run: async () => {
      const shouldStartHidden = di.inject(shouldStartHiddenInjectable);
      const shouldStartWindow = !shouldStartHidden;
      const createFirstApplicationWindow = di.inject(createFirstApplicationWindowInjectable);
      const splashWindow = di.inject(splashWindowInjectable);
      const openDeepLink = di.inject(openDeepLinkInjectable);
      const commandLineArguments = di.inject(commandLineArgumentsInjectable);
      const initialWindowIsDecided = di.inject(initialWindowIsDecidedInjectable);
      const letOthersOpenWindow = () => runInAction(() => initialWindowIsDecided.set(true));

      if (shouldStartWindow) {
        const deepLinkUrl = getDeepLinkUrl(commandLineArguments);

        if (deepLinkUrl) {
          letOthersOpenWindow();
          await openDeepLink(deepLinkUrl);
        } else {
          const applicationWindow = createFirstApplicationWindow();
          const windowHasStarted = applicationWindow.start();

          // Not after the start: the window waits for extensions, which may wait for the window
          letOthersOpenWindow();

          await windowHasStarted;
        }

        splashWindow.close();
      } else {
        letOthersOpenWindow();
      }
    },
  }),
  injectionToken: afterApplicationIsLoadedInjectionToken,
});

export default showInitialWindowInjectable;
