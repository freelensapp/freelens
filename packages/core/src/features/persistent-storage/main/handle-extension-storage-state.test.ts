/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import fsInjectable from "../../../main/fs/fs.injectable";
import readJsonSyncInjectable from "../../../main/fs/read-json-sync.injectable";
import writeJsonSyncInjectable from "../../../main/fs/write-json-sync.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import { createExtensionPersistentStorageInjectionToken } from "../common/extension-storage";
import handleExtensionPersistentStorageStateInjectable from "./handle-extension-storage-state.injectable";
import readExtensionStoreFileInjectable from "./read-extension-store-file.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type { PersistentStorage } from "../common/create.injectable";
import type { ExtensionPersistentStorageStateRequest } from "../common/extension-storage";

interface SomeModel {
  token: string;
  migrated?: boolean;
}

const cwd = "/some-user-data/extension-store/some-extension";
const filePath = `${cwd}/some-store.json`;

const request: ExtensionPersistentStorageStateRequest = {
  extensionName: "some-extension",
  configName: "some-store",
  cwd,
  options: { defaults: { token: "default" }, projectVersion: "1.0.0" },
};

describe("the listener that answers a frame with the state of an extension store", () => {
  let di: DiContainer;
  let ask: (request: unknown) => unknown;
  let sendMessageToChannel: Mock;
  let readFile: Mock;
  let state: SomeModel;

  const createMainStore = () =>
    di.inject(createExtensionPersistentStorageInjectionToken)<SomeModel>({
      extensionName: "some-extension",
      configName: "some-store",
      cwd,
      projectVersion: "1.0.0",
      defaults: { token: "default" },
      migrations: {
        "1.0.0": (store) => {
          store.set("migrated", true);
        },
      },
      fromStore: (data) => {
        runInAction(() => {
          state.token = data.token ?? "default";
          state.migrated = data.migrated;
        });
      },
      toJSON: () => ({ token: state.token, migrated: state.migrated }),
    });

  const fileExists = () => di.inject(fsInjectable).pathExistsSync(filePath);
  const readTheFile = () => di.inject(readJsonSyncInjectable)(filePath);

  beforeEach(() => {
    di = getDiForUnitTesting();
    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    state = observable({ token: "initial" });

    sendMessageToChannel = vi.fn();
    di.override(sendMessageToChannelInjectionToken, () => sendMessageToChannel);

    // What the fake of the tests reads: the JSON of the in-memory disk, over
    // the defaults, without the bookkeeping of conf.
    const readJsonSync = di.inject(readJsonSyncInjectable);

    readFile = vi.fn(({ filePath, options }) => {
      let stored: Record<string, unknown>;

      try {
        stored = { ...readJsonSync(filePath) };
      } catch {
        stored = {};
      }

      delete stored.__internal__;

      return { ...options.defaults, ...stored };
    });
    di.override(readExtensionStoreFileInjectable, () => readFile as any);

    const { handler } = di.inject(handleExtensionPersistentStorageStateInjectable);

    ask = (request) => handler(request as ExtensionPersistentStorageStateRequest);
  });

  describe("given main has no store on the file, and the file has no version yet", () => {
    beforeEach(() => {
      di.inject(writeJsonSyncInjectable)(filePath, { token: "from-file" });
    });

    describe("when a frame asks", () => {
      let answer: unknown;

      beforeEach(() => {
        answer = ask(request);
      });

      it("answers with the file over the defaults, and its path", () => {
        expect(answer).toEqual({
          callWasSuccessful: true,
          response: { path: filePath, state: { token: "from-file" } },
        });
      });

      it("leaves the file as it is: no version recorded, no defaults written", () => {
        expect(readTheFile()).toEqual({ token: "from-file" });
      });

      describe("when main loads its own store on the file", () => {
        let storage: PersistentStorage;

        beforeEach(() => {
          storage = createMainStore();
          storage.loadAndStartSyncing();
        });

        it("runs main's migrations, which the read of the frame did not skip", () => {
          expect(state).toEqual({ token: "from-file", migrated: true });
        });

        it("sends the migrated state to the frames once, on the sync channel of the file", () => {
          expect(sendMessageToChannel).toHaveBeenCalledOnce();
          expect(sendMessageToChannel).toHaveBeenCalledWith(
            { id: `store-sync-renderer:${filePath}` },
            { token: "from-file", migrated: true },
          );
        });

        it("answers the next frame with the state of main's store, without reading the file", () => {
          readFile.mockClear();
          runInAction(() => {
            state.token = "changed-in-main";
          });

          expect(ask(request)).toEqual({
            callWasSuccessful: true,
            response: { path: filePath, state: { token: "changed-in-main", migrated: true } },
          });
          expect(readFile).not.toHaveBeenCalled();
        });

        it("does not send the state again when main loads the store again with no frame reading in between", () => {
          sendMessageToChannel.mockClear();
          storage.loadAndStartSyncing();

          expect(sendMessageToChannel).not.toHaveBeenCalledWith(
            { id: `store-sync-renderer:${filePath}` },
            expect.anything(),
          );
        });

        describe("when main stops syncing the store", () => {
          beforeEach(() => {
            storage.stopSyncing();
            readFile.mockClear();
          });

          it("answers from the file again", () => {
            expect(ask(request)).toMatchObject({ callWasSuccessful: true, response: { path: filePath } });
            expect(readFile).toHaveBeenCalledOnce();
          });
        });
      });
    });
  });

  describe("given main has loaded its store on the file, and no frame read it before", () => {
    beforeEach(() => {
      di.inject(writeJsonSyncInjectable)(filePath, { token: "from-file" });
      createMainStore().loadAndStartSyncing();
      sendMessageToChannel.mockClear();
    });

    it("did not send the state to the frames on load", () => {
      expect(sendMessageToChannel).not.toHaveBeenCalledWith(
        { id: `store-sync-renderer:${filePath}` },
        expect.anything(),
      );
    });

    it("answers with the state of main's store", () => {
      expect(ask(request)).toEqual({
        callWasSuccessful: true,
        response: { path: filePath, state: { token: "from-file", migrated: true } },
      });
    });

    it("answers a request whose cwd names the same directory differently with the same store", () => {
      expect(ask({ ...request, cwd: `${cwd}/../some-extension/` })).toMatchObject({
        callWasSuccessful: true,
        response: { path: filePath, state: { migrated: true } },
      });
    });
  });

  describe("given no file", () => {
    let answer: unknown;

    beforeEach(() => {
      answer = ask(request);
    });

    it("answers with the defaults", () => {
      expect(answer).toEqual({
        callWasSuccessful: true,
        response: { path: filePath, state: { token: "default" } },
      });
    });

    it("leaves the file missing", () => {
      expect(fileExists()).toBe(false);
    });
  });

  describe("given the file cannot be read", () => {
    beforeEach(() => {
      readFile.mockImplementation(() => {
        throw new Error("some-error");
      });
    });

    it("answers with the error", () => {
      expect(ask(request)).toEqual({
        callWasSuccessful: false,
        error: `Cannot read ${filePath}: some-error`,
      });
    });
  });

  it.each([
    ["a request that is not an object", "some-request"],
    ["a relative cwd", { ...request, cwd: "relative" }],
    ["a configName with a separator", { ...request, configName: "../../some-store" }],
    ["a fileExtension with a separator", { ...request, options: { fileExtension: "json/../../x" } }],
    ["an option that is a function's name", { ...request, options: { migrations: {} } }],
    ["an unknown field", { ...request, filePath: "/etc/passwd" }],
  ])("refuses %s before it touches the file system", (_, refusedRequest) => {
    expect(ask(refusedRequest)).toMatchObject({ callWasSuccessful: false, error: expect.any(String) });
    expect(readFile).not.toHaveBeenCalled();
  });
});
