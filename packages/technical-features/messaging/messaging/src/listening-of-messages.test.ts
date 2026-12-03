/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { applicationFeature, startApplicationInjectionToken } from "@freelensapp/application";
import { registerFeature } from "@freelensapp/feature-core";
import { createContainer, type DiContainer, type Injectable } from "@ogre-tools/injectable";
import { registerMobX } from "@ogre-tools/injectable-extension-for-mobx";
import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listeningOfChannelsInjectionToken } from "./features/actual/listening-of-channels/listening-of-channels.injectable";
import {
  type EnlistMessageChannelListener,
  enlistMessageChannelListenerInjectionToken,
} from "./features/actual/message/enlist-message-channel-listener-injection-token";
import { getMessageChannel } from "./features/actual/message/get-message-channel";
import {
  getMessageChannelListenerInjectable,
  type MessageChannel,
  type MessageChannelListener,
} from "./features/actual/message/message-channel-listener-injection-token";
import { messagingFeatureForUnitTesting } from "./features/unit-testing";

import type { Mock, MockedFunction } from "vitest";

describe("listening-of-messages", () => {
  let di: DiContainer;
  let enlistMessageChannelListenerMock: MockedFunction<EnlistMessageChannelListener>;
  let disposeSomeListenerMock: Mock;
  let disposeSomeUnrelatedListenerMock: Mock;

  beforeEach(() => {
    di = createContainer("irrelevant");

    registerMobX(di);

    disposeSomeListenerMock = vi.fn();
    disposeSomeUnrelatedListenerMock = vi.fn();

    enlistMessageChannelListenerMock = vi.fn((listener) =>
      listener.id === "some-channel-id-message-listener-some-listener"
        ? disposeSomeListenerMock
        : disposeSomeUnrelatedListenerMock,
    );

    runInAction(() => {
      registerFeature(di, applicationFeature, messagingFeatureForUnitTesting);
    });

    di.override(enlistMessageChannelListenerInjectionToken, () => enlistMessageChannelListenerMock);
  });

  describe("given listening of channels has not started yet", () => {
    describe("when a new listener gets registered", () => {
      let someChannel: MessageChannel<string>;
      let someMessageHandler: () => void;

      let someListenerInjectable: Injectable<
        MessageChannelListener<MessageChannel<string>>,
        MessageChannelListener<MessageChannel<unknown>>
      >;

      beforeEach(() => {
        someChannel = getMessageChannel("some-channel-id");

        someMessageHandler = () => {};

        someListenerInjectable = getMessageChannelListenerInjectable({
          id: "some-listener",
          channel: someChannel,
          getHandler: () => someMessageHandler,
        });

        runInAction(() => {
          di.register(someListenerInjectable);
        });
      });

      describe("when application is started", () => {
        beforeEach(async () => {
          const startApplication = di.inject(startApplicationInjectionToken);

          await startApplication();
        });

        it("enlists a listener for the channel", () => {
          expect(enlistMessageChannelListenerMock).toHaveBeenCalledWith({
            id: "some-channel-id-message-listener-some-listener",
            channel: someChannel,
            handler: someMessageHandler,
          });
        });

        describe("when another listener gets registered", () => {
          let someOtherListenerInjectable: Injectable<
            MessageChannelListener<MessageChannel<string>>,
            MessageChannelListener<MessageChannel<unknown>>,
            void
          >;

          beforeEach(() => {
            const handler = () => someMessageHandler;

            someOtherListenerInjectable = getMessageChannelListenerInjectable({
              id: "some-other-listener",
              channel: someChannel,
              getHandler: handler,
            });

            enlistMessageChannelListenerMock.mockClear();

            runInAction(() => {
              di.register(someOtherListenerInjectable);
            });
          });

          it("only enlists it as well", () => {
            expect(enlistMessageChannelListenerMock.mock.calls).toEqual([
              [
                {
                  id: "some-channel-id-message-listener-some-other-listener",
                  channel: someChannel,
                  handler: someMessageHandler,
                },
              ],
            ]);
          });

          describe("when one of the listeners gets deregistered", () => {
            beforeEach(() => {
              runInAction(() => {
                di.deregister(someListenerInjectable);
              });
            });

            it("the listener gets disposed", () => {
              expect(disposeSomeListenerMock).toHaveBeenCalled();
            });

            it("the unrelated listener does not get disposed", () => {
              expect(disposeSomeUnrelatedListenerMock).not.toHaveBeenCalled();
            });

            describe("when listening of channels stops", () => {
              beforeEach(() => {
                const listening = di.inject(listeningOfChannelsInjectionToken);

                listening.stop();
              });

              it("remaining listeners get disposed", () => {
                expect(disposeSomeUnrelatedListenerMock).toHaveBeenCalled();
              });

              it("when yet another listener gets registered, does not enlist it", () => {
                enlistMessageChannelListenerMock.mockClear();

                runInAction(() => {
                  di.register(someListenerInjectable);
                });

                expect(enlistMessageChannelListenerMock).not.toHaveBeenCalled();
              });
            });
          });
        });
      });
    });
  });
});
