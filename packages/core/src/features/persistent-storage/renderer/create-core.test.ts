/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  enlistMessageChannelListenerInjectionToken,
  requestFromChannelInjectionToken,
  sendMessageToChannelInjectionToken,
} from "@freelensapp/messaging";
import { action, observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import getConfigurationFileModelInjectable from "../../../main/get-configuration-file-model/get-configuration-file-model.injectable";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";
import { createCorePersistentStorageInjectionToken } from "../common/core-storage";

import type { Result } from "@freelensapp/utilities";

import type { CorePersistentStorage } from "../common/core-storage";

interface SomeModel {
  value: string;
}

describe("a core store in a frame", () => {
  let storage: CorePersistentStorage;
  let state: { value: string };
  let fromStore: ReturnType<typeof vi.fn<(data: Partial<SomeModel>) => void>>;
  let events: string[];
  let listeners: Map<string, (message: unknown) => void>;
  let sendMessageToChannel: ReturnType<typeof vi.fn<(channel: { id: string }, message: unknown) => void>>;
  let answer: PromiseWithResolvers<Result<object, string>>;
  let requestFromChannel: ReturnType<typeof vi.fn<(channel: { id: string }, request: unknown) => Promise<unknown>>>;

  const sendFromMain = (model: SomeModel) => {
    const listener = listeners.get("store-sync-renderer:core:some-store");

    expect(listener).toBeDefined();
    listener?.(model);
  };

  beforeEach(() => {
    const di = getDiForUnitTesting();

    events = [];
    listeners = new Map();
    state = observable({ value: "initial" });
    fromStore = vi.fn(
      action((data: Partial<SomeModel>) => {
        events.push(`fromStore ${data.value}`);
        state.value = data.value ?? "initial";
      }),
    );
    sendMessageToChannel = vi.fn();
    answer = Promise.withResolvers();
    requestFromChannel = vi.fn((channel: { id: string }, request: unknown) => {
      events.push(`request ${channel.id} ${String(request)}`);

      return answer.promise;
    });

    di.override(enlistMessageChannelListenerInjectionToken, () => ({ channel, handler }) => {
      events.push(`listen ${channel.id}`);
      listeners.set(channel.id, handler as (message: unknown) => void);

      return () => {
        events.push(`stop listening ${channel.id}`);
        listeners.delete(channel.id);
      };
    });
    di.override(sendMessageToChannelInjectionToken, () => sendMessageToChannel as any);
    di.override(requestFromChannelInjectionToken, () => requestFromChannel as any);

    storage = di.inject(createCorePersistentStorageInjectionToken)<SomeModel>({
      configName: "some-store",
      fromStore,
      toJSON: () => ({ value: state.value }),
    });
  });

  it("has no conf in the frame to open a file with", () => {
    // conf and the model of a file are registered in main only.
    expect(getDiForUnitTesting().hasRegistrations(getConfigurationFileModelInjectable)).toBe(false);
  });

  describe("when loading", () => {
    let loading: Promise<void>;
    let isLoaded: boolean;

    beforeEach(() => {
      isLoaded = false;
      loading = storage.loadAndStartSyncing().then(() => {
        isLoaded = true;
      });
    });

    it("listens on the sync channel named by configName before it asks main for the state by configName", () => {
      expect(events).toEqual([
        "listen store-sync-renderer:core:some-store",
        "request core-persistent-storage-state some-store",
      ]);
    });

    it("does not apply anything before main answers", async () => {
      await Promise.resolve();

      expect(fromStore).not.toHaveBeenCalled();
      expect(isLoaded).toBe(false);
    });

    describe("when main answers", () => {
      beforeEach(async () => {
        answer.resolve({ callWasSuccessful: true, response: { value: "from-main" } });
        await loading;
      });

      it("applies the answer with fromStore", () => {
        expect(fromStore).toHaveBeenCalledOnce();
        expect(fromStore).toHaveBeenCalledWith({ value: "from-main" });
        expect(state.value).toBe("from-main");
      });

      it("does not send the state it got back to main", () => {
        expect(sendMessageToChannel).not.toHaveBeenCalled();
      });

      it("sends a change made in the frame to main on the channel named by configName", () => {
        runInAction(() => {
          state.value = "changed-in-frame";
        });

        expect(sendMessageToChannel).toHaveBeenCalledWith(
          { id: "store-sync-main:core:some-store" },
          { value: "changed-in-frame" },
        );
      });

      describe("when main sends an update", () => {
        beforeEach(async () => {
          sendFromMain({ value: "update-from-main" });
          await Promise.resolve();
        });

        it("applies it", () => {
          expect(state.value).toBe("update-from-main");
        });

        it("does not send it back to main", () => {
          expect(sendMessageToChannel).not.toHaveBeenCalled();
        });

        it("still sends a later change made in the frame to main", () => {
          runInAction(() => {
            state.value = "changed-in-frame";
          });

          expect(sendMessageToChannel).toHaveBeenCalledWith(
            { id: "store-sync-main:core:some-store" },
            { value: "changed-in-frame" },
          );
        });
      });

      describe("when syncing stops", () => {
        beforeEach(() => {
          storage.stopSyncing();
        });

        it("stops listening", () => {
          expect(listeners.size).toBe(0);
        });

        it("no longer sends a change made in the frame", () => {
          runInAction(() => {
            state.value = "changed-in-frame";
          });

          expect(sendMessageToChannel).not.toHaveBeenCalled();
        });
      });
    });

    describe("given main sends an update before its answer arrives", () => {
      beforeEach(() => {
        sendFromMain({ value: "first-update" });
        sendFromMain({ value: "newer-update" });
      });

      it("does not apply the update before the answer", () => {
        expect(fromStore).not.toHaveBeenCalled();
      });

      describe("when main answers", () => {
        beforeEach(async () => {
          answer.resolve({ callWasSuccessful: true, response: { value: "answer" } });
          await loading;
        });

        it("applies the last update, which the answer does not overwrite", () => {
          expect(fromStore).toHaveBeenCalledOnce();
          expect(state.value).toBe("newer-update");
        });

        it("does not send anything to main", () => {
          expect(sendMessageToChannel).not.toHaveBeenCalled();
        });
      });
    });

    describe("when main refuses", () => {
      let error: unknown;

      beforeEach(async () => {
        answer.resolve({ callWasSuccessful: false, error: 'There is no core store named "some-store"' });
        error = await loading.catch((caught: unknown) => caught);
      });

      it("fails the load with main's message", () => {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('There is no core store named "some-store"');
        expect(isLoaded).toBe(false);
      });

      it("applies nothing and stops listening", () => {
        expect(fromStore).not.toHaveBeenCalled();
        expect(listeners.size).toBe(0);
      });
    });

    describe("when syncing stops before main answers", () => {
      beforeEach(async () => {
        storage.stopSyncing();
        answer.resolve({ callWasSuccessful: true, response: { value: "answer" } });
        await loading;
      });

      it("does not apply the answer", () => {
        expect(fromStore).not.toHaveBeenCalled();
      });

      it("does not send a change made in the frame", () => {
        runInAction(() => {
          state.value = "changed-in-frame";
        });

        expect(sendMessageToChannel).not.toHaveBeenCalled();
      });
    });
  });
});
