/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import writeJsonSyncInjectable from "../../main/fs/write-json-sync.injectable";
import splashWindowInjectable from "../../main/start-main-application/lens-window/splash-window/splash-window.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

describe("splash screen at start-up", () => {
  const startWith = async (preferences: object) => {
    const start = vi.fn(async () => {});
    const builder = getApplicationBuilder();

    builder.beforeApplicationStart(({ mainDi }) => {
      mainDi.inject(writeJsonSyncInjectable)("/some-directory-for-app-data/some-product-name/lens-user-store.json", {
        preferences,
      });
      mainDi.override(splashWindowInjectable, () => ({
        id: "splash",
        start,
        show: () => {},
        close: () => {},
        send: () => {},
        reload: () => {},
        isVisible: false,
        isStarting: false,
      }));
    });

    await builder.render();

    return start;
  };

  it("is shown by default", async () => {
    expect(await startWith({})).toHaveBeenCalled();
  });

  it("is not shown when the preference is off", async () => {
    expect(await startWith({ showSplashScreen: false })).not.toHaveBeenCalled();
  });
});
