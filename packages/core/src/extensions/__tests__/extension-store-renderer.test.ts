/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  enlistMessageChannelListenerInjectionToken,
  requestFromChannelSyncInjectionToken,
  sendMessageToChannelInjectionToken,
} from "@freelensapp/messaging";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import joinPathsInjectable from "../../common/path/join-paths.injectable";
import platformInjectable from "../../common/vars/platform.injectable";
import getConfigurationFileModelInjectable from "../../main/get-configuration-file-model/get-configuration-file-model.injectable";
import { getDiForUnitTesting } from "../../renderer/getDiForUnitTesting";
import { BaseExtensionStore } from "../base-extension-store";
import { Disposers } from "../lens-extension";

import type { Result } from "@freelensapp/utilities";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type {
  ExtensionPersistentStorageState,
  ExtensionPersistentStorageStateRequest,
} from "../../features/persistent-storage/common/extension-storage";
import type { ExtensionStoreParams } from "../base-extension-store";
import type { LensExtension } from "../lens-extension";

interface SomeModel {
  token: string;
  legacyToken?: string;
}

const filePath = "/some-user-data/extension-store/some-extension/some-store.json";

class SomeStore extends BaseExtensionStore<SomeModel> {
  @observable accessor token = "initial";

  constructor(params: Partial<ExtensionStoreParams<SomeModel>> = {}) {
    super({
      configName: "some-store",
      defaults: { token: "default" },
      ...params,
    });
  }

  fromStore({ token = "default" }: Partial<SomeModel>) {
    runInAction(() => {
      this.token = token;
    });
  }

  toJSON(): SomeModel {
    return { token: this.token };
  }
}

/**
 * What the Kafka extension does: it reads the store right after
 * `super.loadExtension()` to migrate legacy keys, and tells the load from a
 * sync by a flag it sets around the call.
 */
class KafkaLikeStore extends BaseExtensionStore<SomeModel> {
  @observable accessor token = "initial";
  legacyToken: string | undefined;
  isLoading = false;
  readonly loadsSeenByFromStore: boolean[] = [];

  constructor() {
    super({ configName: "some-store", defaults: { token: "default" } });
  }

  override loadExtension(extension: LensExtension) {
    this.isLoading = true;

    try {
      super.loadExtension(extension);
    } finally {
      this.isLoading = false;
    }

    if (this.legacyToken !== undefined && this.token === "default") {
      runInAction(() => {
        this.token = this.legacyToken!;
      });
    }
  }

  fromStore({ token = "default", legacyToken }: Partial<SomeModel>) {
    this.loadsSeenByFromStore.push(this.isLoading);

    if (this.isLoading) {
      this.legacyToken = legacyToken;
    }

    runInAction(() => {
      this.token = token;
    });
  }

  toJSON(): SomeModel {
    return { token: this.token };
  }
}

interface FakeExtension {
  readonly extension: LensExtension;
  readonly disable: () => void;
}

/**
 * The part of an extension a store reads: its name, version and store name,
 * and the disposers that run when it is disabled.
 */
const createExtension = (storeName = "some-extension"): FakeExtension => {
  const disposers: (() => void)[] = [];
  const extension = {
    name: "some-extension",
    version: "1.2.3",
    storeName,
    [Disposers]: disposers,
  } as unknown as LensExtension;

  return {
    extension,
    disable: () => {
      for (const dispose of disposers.splice(0)) {
        dispose();
      }
    },
  };
};

describe("an extension store in a frame", () => {
  let di: DiContainer;
  let events: string[];
  let listeners: Map<string, (message: unknown) => void>;
  let sendMessageToChannel: Mock;
  let requestFromChannelSync: Mock<
    (
      channel: { id: string },
      request: ExtensionPersistentStorageStateRequest,
    ) => Result<ExtensionPersistentStorageState, string>
  >;

  const answer = (state: object): Result<ExtensionPersistentStorageState, string> => ({
    callWasSuccessful: true,
    response: { path: filePath, state },
  });

  const sendFromMain = (model: SomeModel) => {
    const listener = listeners.get(`store-sync-renderer:${filePath}`);

    expect(listener).toBeDefined();
    listener?.(model);
  };

  beforeEach(() => {
    di = getDiForUnitTesting();
    events = [];
    listeners = new Map();

    di.override(directoryForUserDataInjectable, () => "/some-user-data");

    sendMessageToChannel = vi.fn();
    di.override(sendMessageToChannelInjectionToken, () => sendMessageToChannel);

    di.override(enlistMessageChannelListenerInjectionToken, () => ({ channel, handler }) => {
      events.push(`listen ${channel.id}`);
      listeners.set(channel.id, handler as (message: unknown) => void);

      return () => {
        events.push(`stop listening ${channel.id}`);
        listeners.delete(channel.id);
      };
    });

    requestFromChannelSync = vi.fn((channel) => {
      events.push(`request ${channel.id}`);

      return answer({ token: "from-main" });
    });
    di.override(requestFromChannelSyncInjectionToken, () => requestFromChannelSync as any);
  });

  afterEach(() => {
    SomeStore.resetInstance();
    KafkaLikeStore.resetInstance();
  });

  it("has no conf in the frame to open a file with", () => {
    // conf and the model of a file are registered in main only.
    expect(di.hasRegistrations(getConfigurationFileModelInjectable)).toBe(false);
  });

  describe("when the store is loaded for an extension", () => {
    let store: SomeStore;
    let extension: FakeExtension;

    beforeEach(() => {
      extension = createExtension();
      store = SomeStore.createInstance<SomeStore>();
      store.loadExtension(extension.extension);
    });

    it("has main's state before loadExtension() returns", () => {
      expect(store.token).toBe("from-main");
    });

    it("asks main synchronously, then listens on the channel of the path main answered with", () => {
      expect(events).toEqual(["request extension-persistent-storage-state", `listen store-sync-renderer:${filePath}`]);
    });

    it("sends the extension, configName, the default cwd and the options that survive structured cloning", () => {
      expect(requestFromChannelSync).toHaveBeenCalledWith(
        { id: "extension-persistent-storage-state", synchronous: true },
        {
          extensionName: "some-extension",
          configName: "some-store",
          cwd: "/some-user-data/extension-store/some-extension",
          options: { defaults: { token: "default" }, projectVersion: "1.2.3" },
        },
      );
    });

    it("does not send the state it got back to main", () => {
      expect(sendMessageToChannel).not.toHaveBeenCalled();
    });

    it("sends a change made in the frame to main, on the channel of the path", () => {
      runInAction(() => {
        store.token = "changed-in-frame";
      });

      expect(sendMessageToChannel).toHaveBeenCalledWith(
        { id: `store-sync-main:${filePath}` },
        { token: "changed-in-frame" },
      );
    });

    describe("when main sends an update after the load", () => {
      beforeEach(async () => {
        sendFromMain({ token: "update-from-main" });
        await Promise.resolve();
      });

      it("applies it", () => {
        expect(store.token).toBe("update-from-main");
      });

      it("does not send it back to main", () => {
        expect(sendMessageToChannel).not.toHaveBeenCalled();
      });

      it("still sends a later change made in the frame", () => {
        runInAction(() => {
          store.token = "changed-in-frame";
        });

        expect(sendMessageToChannel).toHaveBeenCalledWith(
          { id: `store-sync-main:${filePath}` },
          { token: "changed-in-frame" },
        );
      });
    });

    describe("when the extension is disabled", () => {
      beforeEach(() => {
        extension.disable();
      });

      it("stops listening", () => {
        expect(listeners.size).toBe(0);
      });

      it("no longer sends a change made in the frame", () => {
        runInAction(() => {
          store.token = "changed-in-frame";
        });

        expect(sendMessageToChannel).not.toHaveBeenCalled();
      });
    });

    describe("when the store is loaded again", () => {
      beforeEach(() => {
        store.loadExtension(extension.extension);
      });

      it("listens once", () => {
        expect(listeners.size).toBe(1);
      });

      it("sends a change once", () => {
        runInAction(() => {
          store.token = "changed-in-frame";
        });

        expect(sendMessageToChannel).toHaveBeenCalledTimes(1);
      });
    });

    it("load() asks main again, synchronously, as the deprecated way to reload", () => {
      requestFromChannelSync.mockReturnValue(answer({ token: "reloaded" }));

      store.load();

      expect(store.token).toBe("reloaded");
    });
  });

  describe("given options of every kind", () => {
    beforeEach(() => {
      new SomeStore({
        cwd: "/some-other-directory",
        projectVersion: "4.5.6",
        fileExtension: "data",
        projectSuffix: "some-suffix",
        configFileMode: 0o600,
        accessPropertiesByDotNotation: false,
        clearInvalidConfig: true,
        encryptionKey: "some-key",
        schema: { token: { type: "string" } },
        serialize: (value: unknown) => JSON.stringify(value),
        deserialize: (text: string) => JSON.parse(text),
        migrations: { "1.0.0": () => {} },
        beforeEachMigration: () => {},
        watch: true,
      }).loadExtension(createExtension().extension);
    });

    it("sends rawParams.cwd, and only the options that are not functions", () => {
      expect(requestFromChannelSync.mock.calls[0][1]).toEqual({
        extensionName: "some-extension",
        configName: "some-store",
        cwd: "/some-other-directory",
        options: {
          defaults: { token: "default" },
          projectVersion: "4.5.6",
          fileExtension: "data",
          projectSuffix: "some-suffix",
          configFileMode: 0o600,
          accessPropertiesByDotNotation: false,
          clearInvalidConfig: true,
          encryptionKey: "some-key",
          schema: { token: { type: "string" } },
        },
      });
    });
  });

  describe.each([
    {
      platform: "win32",
      userData: "C:\\Users\\me\\AppData\\Roaming\\Freelens",
      expected: "C:\\Users\\me\\AppData\\Roaming\\Freelens\\extension-store\\@scope\\name",
    },
    {
      platform: "win32",
      userData: "\\\\server\\profiles\\me\\AppData\\Roaming\\Freelens",
      expected: "\\\\server\\profiles\\me\\AppData\\Roaming\\Freelens\\extension-store\\@scope\\name",
    },
    {
      platform: "darwin",
      userData: "/Users/me/Library/Application Support/Freelens",
      expected: "/Users/me/Library/Application Support/Freelens/extension-store/@scope/name",
    },
    {
      platform: "linux",
      userData: "/home/me/.config/Freelens",
      expected: "/home/me/.config/Freelens/extension-store/@scope/name",
    },
  ] as const)(
    "on $platform, given the user data in $userData and a scoped store name",
    ({ platform, userData, expected }) => {
      class CwdStore extends SomeStore {
        currentCwd() {
          return this.cwd();
        }
      }

      let store: CwdStore;

      beforeEach(() => {
        // The path functions of the platform, not the POSIX ones of the tests
        di.unoverride(joinPathsInjectable);
        di.override(platformInjectable, () => platform);
        di.override(directoryForUserDataInjectable, () => userData);

        store = CwdStore.createInstance<CwdStore>();
        store.loadExtension(createExtension("@scope/name").extension);
      });

      afterEach(() => {
        CwdStore.resetInstance();
      });

      it("cwd() gives the directory node:path of the platform gives", () => {
        expect(store.currentCwd()).toBe(expected);
      });

      it("sends that directory to main", () => {
        expect(requestFromChannelSync.mock.calls[0][1]).toMatchObject({ cwd: expected });
      });
    },
  );

  describe("given a subclass that overrides cwd()", () => {
    class OtherDirectoryStore extends SomeStore {
      protected override cwd() {
        return "/overridden-directory";
      }
    }

    beforeEach(() => {
      OtherDirectoryStore.createInstance<OtherDirectoryStore>().loadExtension(createExtension().extension);
    });

    afterEach(() => {
      OtherDirectoryStore.resetInstance();
    });

    it("sends the directory of the override", () => {
      expect(requestFromChannelSync.mock.calls[0][1]).toMatchObject({ cwd: "/overridden-directory" });
    });
  });

  describe("given main refuses", () => {
    beforeEach(() => {
      requestFromChannelSync.mockReturnValue({ callWasSuccessful: false, error: "cwd must be an absolute path" });
    });

    it("loadExtension() throws main's message, and nothing listens", () => {
      const store = SomeStore.createInstance<SomeStore>();

      expect(() => store.loadExtension(createExtension().extension)).toThrow("cwd must be an absolute path");
      expect(store.token).toBe("initial");
      expect(listeners.size).toBe(0);
    });
  });

  describe("given a subclass that migrates legacy keys right after the load, as the Kafka extension does", () => {
    let store: KafkaLikeStore;

    beforeEach(() => {
      requestFromChannelSync.mockReturnValue(answer({ token: "default", legacyToken: "legacy" }));
      store = KafkaLikeStore.createInstance<KafkaLikeStore>();
      store.loadExtension(createExtension().extension);
    });

    it("runs fromStore inside its loadExtension, with the flag of the load set", () => {
      expect(store.loadsSeenByFromStore).toEqual([true]);
    });

    it("has migrated the legacy key when loadExtension() returns", () => {
      expect(store.token).toBe("legacy");
    });

    it("sends the migrated state to main", () => {
      expect(sendMessageToChannel).toHaveBeenCalledWith({ id: `store-sync-main:${filePath}` }, { token: "legacy" });
    });

    it("tells a sync from main from the load", async () => {
      sendFromMain({ token: "update-from-main" });
      await Promise.resolve();

      expect(store.loadsSeenByFromStore).toEqual([true, false]);
      expect(store.token).toBe("update-from-main");
    });
  });
});
