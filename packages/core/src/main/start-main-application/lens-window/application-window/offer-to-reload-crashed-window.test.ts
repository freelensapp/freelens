/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { beforeEach, describe, expect, it, vi } from "vitest";
import electronDialogInjectable from "../../../electron-app/features/electron-dialog.injectable";
import requestQuitOfAppInjectable from "../../../electron-app/features/require-quit.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import offerToReloadCrashedWindowInjectable from "./offer-to-reload-crashed-window.injectable";

import type { Logger } from "@freelensapp/logger";

import type { BrowserWindow, Dialog } from "electron";

describe("offer-to-reload-crashed-window", () => {
  let logError: ReturnType<typeof vi.fn>;
  let showMessageBox: ReturnType<typeof vi.fn>;
  let isDestroyed: ReturnType<typeof vi.fn>;
  let reload: ReturnType<typeof vi.fn>;
  let quit: ReturnType<typeof vi.fn>;
  let browserWindow: BrowserWindow;
  let answer: (response: number) => Promise<void>;

  beforeEach(() => {
    const di = getDiForUnitTesting();
    let resolveMessage: (result: { response: number }) => void;

    logError = vi.fn();
    showMessageBox = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveMessage = resolve;
        }),
    );
    isDestroyed = vi.fn(() => false);
    reload = vi.fn();
    quit = vi.fn();
    browserWindow = { getTitle: () => "Some App", isDestroyed } as unknown as BrowserWindow;

    di.override(loggerInjectionToken, () => ({ error: logError }) as unknown as Logger);
    di.override(electronDialogInjectable, () => ({ showMessageBox }) as unknown as Dialog);
    di.override(requestQuitOfAppInjectable, () => quit as () => void);

    const handled = di.inject(offerToReloadCrashedWindowInjectable)(
      "some-window",
      browserWindow,
      reload as () => void,
      {
        reason: "crashed",
        exitCode: 5,
      },
    );

    answer = async (response) => {
      resolveMessage({ response });
      await handled;
    };
  });

  it("logs the reason and the exit code", () => {
    expect(logError).toHaveBeenCalledWith(
      '[CREATE-ELECTRON-WINDOW]: Window "some-window" has crashed (reason: crashed, exit code: 5)',
    );
  });

  it("shows a message on the window, without reloading it on its own", () => {
    expect(showMessageBox).toHaveBeenCalledExactlyOnceWith(browserWindow, {
      type: "error",
      title: "Some App",
      message: "The window has crashed",
      detail: "Its process ended unexpectedly (reason: crashed, exit code: 5).",
      buttons: ["Reload", "Quit"],
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads the window when the user chooses so", async () => {
    await answer(0);

    expect(reload).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();
  });

  it("quits the app when the user chooses so", async () => {
    await answer(1);

    expect(quit).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does nothing when the window was closed in the meantime", async () => {
    isDestroyed.mockReturnValue(true);
    await answer(0);

    expect(reload).not.toHaveBeenCalled();
    expect(quit).not.toHaveBeenCalled();
  });
});
