/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import asyncFn from "@async-fn/vitest";
import { registerFeature } from "@freelensapp/feature-core";
import { createContainer, DiContainer } from "@ogre-tools/injectable";
import { getPromiseStatus } from "@ogre-tools/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import electronAppInjectable from "../electron/electron-app.injectable";
import { applicationFeatureForElectronMain } from "../feature";
import whenAppIsReadyInjectable from "./when-app-is-ready.injectable";

import type { AsyncFnMock } from "@async-fn/vitest";

describe("when-app-is-ready", () => {
  let di: DiContainer;
  let whenReadyMock: AsyncFnMock<() => Promise<void>>;

  beforeEach(() => {
    di = createContainer("irrelevant");

    registerFeature(di, applicationFeatureForElectronMain);

    whenReadyMock = asyncFn();

    di.override(electronAppInjectable, () => ({ whenReady: whenReadyMock }) as unknown);
  });

  describe("when called", () => {
    let actualPromise: Promise<void>;

    beforeEach(() => {
      const whenAppIsReady = di.inject(whenAppIsReadyInjectable);

      actualPromise = whenAppIsReady();
    });

    it("does not resolve yet", async () => {
      const promiseStatus = await getPromiseStatus(actualPromise);

      expect(promiseStatus.fulfilled).toBe(false);
    });

    it("when app is ready, resolves", async () => {
      await whenReadyMock.resolve();

      const promiseStatus = await getPromiseStatus(actualPromise);

      expect(promiseStatus.fulfilled).toBe(true);
    });
  });
});
