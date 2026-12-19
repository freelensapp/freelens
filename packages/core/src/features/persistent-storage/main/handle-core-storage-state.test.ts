/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import writeJsonSyncInjectable from "../../../main/fs/write-json-sync.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import weblinksStateInjectable from "../../weblinks/common/state.injectable";
import weblinksPersistentStorageInjectable from "../../weblinks/common/storage.injectable";
import { createCorePersistentStorageInjectionToken } from "../common/core-storage";
import createPersistentStorageInjectable from "./create.injectable";
import handleCorePersistentStorageStateInjectable from "./handle-core-storage-state.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

describe("the channel listener that answers the state of a core store", () => {
  let di: DiContainer;

  const request = (configName: unknown) =>
    di.inject(handleCorePersistentStorageStateInjectable).handler(configName as string);

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-directory-for-user-data");
    di.inject(writeJsonSyncInjectable)("/some-directory-for-user-data/lens-weblink-store.json", {
      weblinks: [{ id: "some-id", name: "Some weblink", url: "https://some.url" }],
    });
  });

  describe("given main has loaded a core store", () => {
    beforeEach(async () => {
      await di.inject(weblinksPersistentStorageInjectable).loadAndStartSyncing();
    });

    it("answers with its state for its configName", async () => {
      expect(await request("lens-weblink-store")).toEqual({
        callWasSuccessful: true,
        response: {
          weblinks: [{ id: "some-id", name: "Some weblink", url: "https://some.url" }],
        },
      });
    });

    it("answers with main's state, not with what the file held when it was loaded", async () => {
      runInAction(() => {
        di.inject(weblinksStateInjectable).set("other-id", { id: "other-id", name: "Other", url: "https://other.url" });
      });

      expect(await request("lens-weblink-store")).toEqual({
        callWasSuccessful: true,
        response: {
          weblinks: [
            { id: "some-id", name: "Some weblink", url: "https://some.url" },
            { id: "other-id", name: "Other", url: "https://other.url" },
          ],
        },
      });
    });

    it("refuses a name that is not the name of a core store", async () => {
      expect(await request("some-unknown-store")).toEqual({
        callWasSuccessful: false,
        error: 'There is no core store named "some-unknown-store"',
      });
    });

    it.each([undefined, null, 42, { configName: "lens-weblink-store" }, ["lens-weblink-store"]])(
      "refuses a name that is not a string: %j",
      async (configName) => {
        expect(await request(configName)).toEqual({
          callWasSuccessful: false,
          error: "The name of a store must be a string",
        });
      },
    );

    it("refuses a name inherited from Object", async () => {
      expect(await request("__proto__")).toMatchObject({ callWasSuccessful: false });
      expect(await request("constructor")).toMatchObject({ callWasSuccessful: false });
    });
  });

  describe("given an extension store, created in another folder", () => {
    beforeEach(() => {
      const createPersistentStorage = di.inject(createPersistentStorageInjectable);

      di.inject(writeJsonSyncInjectable)("/some-extension-store/some-extension-store.json", { some: "data" });
      di.inject(writeJsonSyncInjectable)("/some-extension-store/lens-weblink-store.json", { weblinks: [] });

      createPersistentStorage({
        configName: "some-extension-store",
        cwd: "/some-extension-store",
        projectVersion: "1.0.0",
        fromStore: () => {},
        toJSON: () => ({ some: "data" }),
      }).loadAndStartSyncing();
    });

    it("refuses its configName", async () => {
      expect(await request("some-extension-store")).toEqual({
        callWasSuccessful: false,
        error: 'There is no core store named "some-extension-store"',
      });
    });

    describe("given an extension store with the configName of a core store", () => {
      beforeEach(async () => {
        di.inject(createPersistentStorageInjectable)({
          configName: "lens-weblink-store",
          cwd: "/some-extension-store",
          projectVersion: "1.0.0",
          fromStore: () => {},
          toJSON: () => ({ weblinks: [] }),
        }).loadAndStartSyncing();

        await di.inject(weblinksPersistentStorageInjectable).loadAndStartSyncing();
      });

      it("answers with the core store's state for that name", async () => {
        expect(await request("lens-weblink-store")).toEqual({
          callWasSuccessful: true,
          response: {
            weblinks: [{ id: "some-id", name: "Some weblink", url: "https://some.url" }],
          },
        });
      });
    });
  });

  describe("given a core store main has created but not loaded yet", () => {
    beforeEach(() => {
      di.inject(weblinksPersistentStorageInjectable);
    });

    it("answers only once main has loaded it, with the loaded state", async () => {
      const onAnswer = vi.fn();
      const answer = Promise.resolve(request("lens-weblink-store")).then(onAnswer);

      await Promise.resolve();
      expect(onAnswer).not.toHaveBeenCalled();

      await di.inject(weblinksPersistentStorageInjectable).loadAndStartSyncing();
      await answer;

      expect(onAnswer).toHaveBeenCalledWith({
        callWasSuccessful: true,
        response: {
          weblinks: [{ id: "some-id", name: "Some weblink", url: "https://some.url" }],
        },
      });
    });
  });

  describe("given a core store whose load failed", () => {
    beforeEach(() => {
      const storage = di.inject(createCorePersistentStorageInjectionToken)({
        configName: "some-core-store",
        projectVersion: "1.0.0",
        fromStore: () => {
          throw new Error("some load error");
        },
        toJSON: () => ({}),
      });

      expect(() => storage.loadAndStartSyncing()).toThrow("some load error");
    });

    it("answers with the error rather than waiting for a load", async () => {
      expect(await request("some-core-store")).toEqual({
        callWasSuccessful: false,
        error: "Error: some load error",
      });
    });
  });

  it("refuses to create a second core store of the same configName", () => {
    const createCorePersistentStorage = di.inject(createCorePersistentStorageInjectionToken);
    const params = {
      configName: "some-core-store",
      projectVersion: "1.0.0",
      fromStore: () => {},
      toJSON: () => ({}),
    };

    createCorePersistentStorage(params);

    expect(() => createCorePersistentStorage(params)).toThrow(
      'A core store named "some-core-store" has already been created',
    );
  });

  it("sends the changes of a core store on the sync channel named by its configName", async () => {
    const sendMessageToChannel = vi.fn();

    di.override(sendMessageToChannelInjectionToken, () => sendMessageToChannel);

    await di.inject(weblinksPersistentStorageInjectable).loadAndStartSyncing();

    runInAction(() => {
      di.inject(weblinksStateInjectable).delete("some-id");
    });

    expect(sendMessageToChannel).toHaveBeenCalledWith(
      { id: "store-sync-renderer:core:lens-weblink-store" },
      { weblinks: [] },
    );
  });
});
