/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { enlistSyncRequestChannelListenerInjectionToken } from "@freelensapp/messaging";
import { getMessageBridgeFake } from "@freelensapp/messaging-fake-bridge";
import { observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import directoryForUserDataInjectable from "../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import readJsonSyncInjectable from "../../main/fs/read-json-sync.injectable";
import writeJsonSyncInjectable from "../../main/fs/write-json-sync.injectable";
import { getDiForUnitTesting as getMainDi } from "../../main/getDiForUnitTesting";
import { getDiForUnitTesting as getRendererDi } from "../../renderer/getDiForUnitTesting";
import { createExtensionPersistentStorageInjectionToken } from "./common/extension-storage";
import handleExtensionPersistentStorageStateInjectable from "./main/handle-extension-storage-state.injectable";

import type { MessageBridgeFake } from "@freelensapp/messaging-fake-bridge";

import type { DiContainer } from "@ogre-tools/injectable";

import type { PersistentStorage } from "./common/create.injectable";
import type { ExtensionPersistentStorageParams } from "./common/extension-storage";

interface SomeModel {
  token: string;
  migrated?: boolean;
}

const cwd = "/some-user-data/extension-store/some-extension";
const filePath = `${cwd}/some-store.json`;

const createStore = (di: DiContainer, extra: Partial<ExtensionPersistentStorageParams<SomeModel>> = {}) => {
  const state = observable<SomeModel>({ token: "initial" });
  const storage = di.inject(createExtensionPersistentStorageInjectionToken)<SomeModel>({
    extensionName: "some-extension",
    configName: "some-store",
    cwd,
    projectVersion: "1.0.0",
    defaults: { token: "default" },
    fromStore: (data) => {
      runInAction(() => {
        state.token = data.token ?? "default";
        state.migrated = data.migrated;
      });
    },
    toJSON: () => ({ token: state.token, ...(state.migrated === undefined ? {} : { migrated: state.migrated }) }),
    ...extra,
  });

  return { state, storage };
};

describe("an extension store loaded by a frame and by main, over the fake bridge", () => {
  let mainDi: DiContainer;
  let rendererDi: DiContainer;
  let frame: { state: SomeModel; storage: PersistentStorage };
  let bridge: MessageBridgeFake;

  const readTheFile = () => mainDi.inject(readJsonSyncInjectable)(filePath);

  beforeEach(() => {
    mainDi = getMainDi();
    rendererDi = getRendererDi();

    mainDi.override(directoryForUserDataInjectable, () => "/some-user-data");
    rendererDi.override(directoryForUserDataInjectable, () => "/some-user-data");

    bridge = getMessageBridgeFake();
    bridge.involve(mainDi, rendererDi);

    mainDi.inject(enlistSyncRequestChannelListenerInjectionToken)(
      mainDi.inject(handleExtensionPersistentStorageStateInjectable),
    );

    mainDi.inject(writeJsonSyncInjectable)(filePath, { token: "from-file" });
  });

  describe("given the frame loads first", () => {
    beforeEach(() => {
      frame = createStore(rendererDi);
      frame.storage.loadAndStartSyncing();
    });

    it("has the state of the file when the load returns", () => {
      expect(frame.state.token).toBe("from-file");
    });

    it("left the file without a version, so main's migrations still run", () => {
      expect(readTheFile()).toEqual({ token: "from-file" });
    });

    describe("when main loads its store, with a migration", () => {
      let main: { state: SomeModel; storage: PersistentStorage };

      beforeEach(() => {
        main = createStore(mainDi, {
          migrations: {
            "1.0.0": (store) => {
              store.set("migrated", true);
            },
          },
        });
        main.storage.loadAndStartSyncing();
      });

      it("the frame gets the migrated state", () => {
        expect(frame.state).toEqual({ token: "from-file", migrated: true });
      });

      it("a change in the frame reaches main and its file", () => {
        runInAction(() => {
          frame.state.token = "changed-in-frame";
        });

        expect(main.state.token).toBe("changed-in-frame");
        expect(readTheFile()).toMatchObject({ token: "changed-in-frame" });
      });

      it("a change in main reaches the frame", () => {
        runInAction(() => {
          main.state.token = "changed-in-main";
        });

        expect(frame.state.token).toBe("changed-in-main");
      });

      it("a second frame gets main's state", () => {
        const secondFrame = createStore(getSecondFrame());

        secondFrame.storage.loadAndStartSyncing();

        expect(secondFrame.state).toEqual({ token: "from-file", migrated: true });
      });
    });
  });

  describe("given only the frame creates the store", () => {
    beforeEach(() => {
      frame = createStore(rendererDi);
      frame.storage.loadAndStartSyncing();
    });

    it("a change in the frame is not written", () => {
      runInAction(() => {
        frame.state.token = "changed-in-frame";
      });

      expect(readTheFile()).toEqual({ token: "from-file" });
    });
  });

  const getSecondFrame = () => {
    const di = getRendererDi();

    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    bridge.involve(di);

    return di;
  };
});
