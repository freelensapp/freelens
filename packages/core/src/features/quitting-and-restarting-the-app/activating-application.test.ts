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
import setupMainWindowVisibilityAfterActivationInjectable from "../../main/electron-app/runnables/setup-main-window-visibility-after-activation.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

describe("activating the application on macOS", () => {
  let builder: ApplicationBuilder;

  const activate = () => builder.mainDi.inject(electronAppInjectable).emit("activate", {}, false);
  const openWindowIds = () => builder.applicationWindow.getAll().map(({ id }) => id);

  beforeEach(() => {
    builder = getApplicationBuilder();

    builder.beforeApplicationStart(({ mainDi }) => {
      mainDi.unoverride(setupMainWindowVisibilityAfterActivationInjectable);
    });
  });

  it("opens the application window once when activated while the application is loading", async () => {
    builder.beforeApplicationStart(({ mainDi }) => {
      runInAction(() => {
        mainDi.register(
          getInjectable({
            id: "activate-while-loading",
            instantiate: () => ({
              run: async () => {
                await flushPromises();
                activate();
                await flushPromises();
              },
            }),
            injectionToken: onLoadOfApplicationInjectionToken,
          }),
        );
      });
    });

    await builder.render();

    expect(openWindowIds()).toEqual(["first-application-window"]);
  });

  it("opens the application window when activated after a hidden start", async () => {
    await builder.startHidden();

    expect(openWindowIds()).toEqual([]);

    activate();
    await flushPromises();

    expect(openWindowIds()).toEqual(["first-application-window"]);
  });
});
