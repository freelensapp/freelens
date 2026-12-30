/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { onLoadOfApplicationInjectionToken } from "@freelensapp/application";
import { flushPromises } from "@freelensapp/test-utils";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import electronAppInjectable from "../../main/electron-app/electron-app.injectable";
import setupDeepLinkingInjectable from "../../main/electron-app/runnables/setup-deep-linking.injectable";
import setupMainWindowVisibilityAfterActivationInjectable from "../../main/electron-app/runnables/setup-main-window-visibility-after-activation.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";
import userPreferencesStateInjectable from "../user-preferences/common/state.injectable";

import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

const waysToOpen: [string, (builder: ApplicationBuilder) => void][] = [
  [
    "activating the application on macOS",
    ({ mainDi }) => mainDi.inject(electronAppInjectable).emit("activate", {}, false),
  ],
  [
    "starting the application a second time",
    ({ mainDi }) => mainDi.inject(electronAppInjectable).emit("second-instance", {}, [], ""),
  ],
  ["the tray menu", (builder) => void builder.tray.click("open-app")],
];

describe.each(waysToOpen)("opening the application window by %s", (_, openWindow) => {
  let builder: ApplicationBuilder;

  const openWindowIds = () => builder.applicationWindow.getAll().map(({ id }) => id);

  const openWindowWhileLoading = ({ showSplashScreen }: { showSplashScreen: boolean }) => {
    builder.beforeApplicationStart(({ mainDi }) => {
      runInAction(() => {
        mainDi.register(
          getInjectable({
            id: "open-window-while-loading",
            instantiate: () => ({
              run: async () => {
                runInAction(() => {
                  mainDi.inject(userPreferencesStateInjectable).showSplashScreen = showSplashScreen;
                });

                await flushPromises();
                openWindow(builder);
                await flushPromises();

                expect(openWindowIds()).toEqual([]);
              },
            }),
            injectionToken: onLoadOfApplicationInjectionToken,
          }),
        );
      });
    });
  };

  beforeEach(() => {
    builder = getApplicationBuilder();

    builder.beforeApplicationStart(({ mainDi }) => {
      mainDi.unoverride(setupMainWindowVisibilityAfterActivationInjectable);
      mainDi.unoverride(setupDeepLinkingInjectable);
      mainDi.inject(electronAppInjectable).setAsDefaultProtocolClient = () => true;
    });
  });

  it.each([true, false])(
    "while the application is loading, opens it once, with showSplashScreen %s",
    async (showSplashScreen) => {
      openWindowWhileLoading({ showSplashScreen });

      await builder.render();
      await flushPromises();

      expect(openWindowIds()).toEqual(["first-application-window"]);
    },
  );

  it("while the application is loading hidden, opens it after the start", async () => {
    openWindowWhileLoading({ showSplashScreen: true });

    await builder.startHidden();
    await flushPromises();

    expect(openWindowIds()).toEqual(["first-application-window"]);
  });

  it("after a hidden start, opens it", async () => {
    await builder.startHidden();

    expect(openWindowIds()).toEqual([]);

    openWindow(builder);
    await flushPromises();

    expect(openWindowIds()).toEqual(["first-application-window"]);
  });
});
