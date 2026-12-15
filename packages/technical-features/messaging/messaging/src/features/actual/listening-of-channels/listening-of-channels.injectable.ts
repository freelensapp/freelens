/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getStartableStoppable, type StartableStoppable } from "@freelensapp/startable-stoppable";
import { getInjectable, getInjectionToken } from "@ogre-tools/injectable";
import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import { type IComputedValue, reaction } from "mobx";
import { enlistMessageChannelListenerInjectionToken } from "../message/enlist-message-channel-listener-injection-token";
import {
  type MessageChannel,
  messageChannelListenerInjectionToken,
} from "../message/message-channel-listener-injection-token";
import { enlistRequestChannelListenerInjectionToken } from "../request/enlist-request-channel-listener-injection-token";
import {
  type RequestChannel,
  requestChannelListenerInjectionToken,
} from "../request/request-channel-listener-injection-token";
import {
  enlistSyncRequestChannelListenerInjectionToken,
  type SyncRequestChannel,
  syncRequestChannelListenerInjectionToken,
} from "../sync-request/sync-request-channel";

export type ListeningOfChannels = StartableStoppable;
export const listeningOfChannelsInjectionToken = getInjectionToken<ListeningOfChannels>({
  id: "listening-of-channels-injection-token",
});

const listening = <
  T extends { id: string; channel: MessageChannel<any> | RequestChannel<any, any> | SyncRequestChannel<any, any> },
>(
  channelListeners: IComputedValue<T[]>,
  enlistChannelListener: (listener: T) => () => void,
  getId: (listener: T) => string,
) => {
  const listenerDisposers = new Map<string, () => void>();

  const reactionDisposer = reaction(
    () => channelListeners.get(),
    (newValues, oldValues = []) => {
      const addedListeners = newValues.filter((newValue) => !oldValues.some((oldValue) => oldValue.id === newValue.id));

      const removedListeners = oldValues.filter(
        (oldValue) => !newValues.some((newValue) => newValue.id === oldValue.id),
      );

      addedListeners.forEach((listener) => {
        const id = getId(listener);

        if (listenerDisposers.has(id)) {
          throw new Error(`Tried to add listener for channel "${listener.channel.id}" but listener already exists.`);
        }

        const disposer = enlistChannelListener(listener);

        listenerDisposers.set(id, disposer);
      });

      removedListeners.forEach((listener) => {
        const dispose = listenerDisposers.get(getId(listener));

        dispose?.();

        listenerDisposers.delete(getId(listener));
      });
    },

    { fireImmediately: true },
  );

  return () => {
    reactionDisposer();
    listenerDisposers.forEach((dispose) => dispose());
  };
};

const listeningOfChannelsInjectable = getInjectable({
  id: "listening-of-channels",

  instantiate: (di) => {
    const enlistMessageChannelListener = di.inject(enlistMessageChannelListenerInjectionToken);

    const enlistRequestChannelListener = di.inject(enlistRequestChannelListenerInjectionToken);

    const enlistSyncRequestChannelListener = di.inject(enlistSyncRequestChannelListenerInjectionToken);

    const computedInjectMany = di.inject(computedInjectManyInjectionToken);

    const messageChannelListeners = computedInjectMany(messageChannelListenerInjectionToken);

    const requestChannelListeners = computedInjectMany(requestChannelListenerInjectionToken);

    const syncRequestChannelListeners = computedInjectMany(syncRequestChannelListenerInjectionToken);

    return getStartableStoppable("listening-of-channels", () => {
      const stopListeningOfMessageChannels = listening(
        messageChannelListeners,
        enlistMessageChannelListener,
        (x) => x.id,
      );

      const stopListeningOfRequestChannels = listening(
        requestChannelListeners,
        enlistRequestChannelListener,
        (x) => x.channel.id,
      );

      const stopListeningOfSyncRequestChannels = listening(
        syncRequestChannelListeners,
        enlistSyncRequestChannelListener,
        (x) => x.channel.id,
      );

      return () => {
        stopListeningOfMessageChannels();
        stopListeningOfRequestChannels();
        stopListeningOfSyncRequestChannels();
      };
    });
  },

  injectionToken: listeningOfChannelsInjectionToken,
});

export default listeningOfChannelsInjectable;
