/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, getInjectionToken } from "@ogre-tools/injectable";

import type { Disposer } from "@freelensapp/utilities";

import type { DiContainerForInjection } from "@ogre-tools/injectable";

/**
 * A channel a frame asks main on and waits for the answer, blocking the frame
 * until main has answered. Only main answers, and only synchronously.
 *
 * Use it only where the caller cannot wait for a promise, because the frame
 * does nothing else while it waits. A request channel is the default.
 */
export interface SyncRequestChannel<Request, Response> {
  readonly id: string;
  readonly synchronous: true;
  readonly _syncRequestSignature?: Request;
  readonly _syncResponseSignature?: Response;
}

export const getSyncRequestChannel = <Request, Response>(id: string): SyncRequestChannel<Request, Response> => ({
  id,
  synchronous: true,
});

export type SyncRequestChannelHandler<Channel> =
  Channel extends SyncRequestChannel<infer Request, infer Response> ? (request: Request) => Response : never;

export interface SyncRequestChannelListener<Channel> {
  id: string;
  channel: Channel;
  handler: SyncRequestChannelHandler<Channel>;
}

export const syncRequestChannelListenerInjectionToken = getInjectionToken<
  SyncRequestChannelListener<SyncRequestChannel<unknown, unknown>>
>({
  id: "sync-request-channel-listener",
});

export interface GetSyncRequestChannelListenerInjectableInfo<Channel extends SyncRequestChannel<unknown, unknown>> {
  id: string;
  channel: Channel;
  getHandler: (di: DiContainerForInjection) => SyncRequestChannelHandler<Channel>;
}

export const getSyncRequestChannelListenerInjectable = <Channel extends SyncRequestChannel<any, any>>(
  info: GetSyncRequestChannelListenerInjectableInfo<Channel>,
) =>
  getInjectable({
    id: `${info.channel.id}-sync-request-listener-${info.id}`,

    instantiate: (di) =>
      ({
        id: `${info.channel.id}-sync-request-listener-${info.id}`,
        channel: info.channel,
        handler: info.getHandler(di),
      }) as SyncRequestChannelListener<Channel>,

    injectionToken: syncRequestChannelListenerInjectionToken,
  });

/**
 * Asks main on a synchronous channel, and returns its answer. Throws when main
 * has no listener on the channel, or when the listener throws, with the
 * message of its error.
 */
export type RequestFromChannelSync = <Request, Response>(
  channel: SyncRequestChannel<Request, Response>,
  request: Request,
) => Response;

export const requestFromChannelSyncInjectionToken = getInjectionToken<RequestFromChannelSync>({
  id: "request-from-sync-request-channel",
});

export type EnlistSyncRequestChannelListener = <Request, Response>(
  listener: SyncRequestChannelListener<SyncRequestChannel<Request, Response>>,
) => Disposer;

export const enlistSyncRequestChannelListenerInjectionToken = getInjectionToken<EnlistSyncRequestChannelListener>({
  id: "listening-to-a-sync-request-channel",
});

/**
 * What main returns to the frame on a synchronous channel: the answer of the
 * listener, or the message of the error it threw. A frame that gets anything
 * else got no answer from a listener.
 */
export type SyncRequestReply<Response> =
  | { readonly status: "answered"; readonly response: Response }
  | { readonly status: "failed"; readonly error: string };

export const isSyncRequestReply = (value: unknown): value is SyncRequestReply<unknown> => {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const { status } = value as { status?: unknown };

  return (
    (status === "answered" && "response" in value) ||
    (status === "failed" && typeof (value as { error?: unknown }).error === "string")
  );
};
