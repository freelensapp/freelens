/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { Semaphore } from "es-toolkit";
import { keyOfNameList, type NameList, type NameListMessage } from "../common/object-names";
import followNameListInjectable from "./follow-name-list.injectable";

import type { ClusterData } from "../../../main/k8s-request.injectable";

/** What one stream asks the cluster for at a time. A map of a large cluster can need hundreds of lists at once. */
const maxRequests = 10;

export interface ObjectNamesStream {
  /** Follows these lists, and no longer those of before that are not among them. */
  readonly follow: (lists: readonly NameList[]) => void;
}

export interface ObjectNamesStreams {
  readonly open: (
    cluster: ClusterData,
    id: string,
    signal: AbortSignal,
    send: (message: NameListMessage) => void,
  ) => void;
  readonly get: (cluster: ClusterData, id: string) => ObjectNamesStream | undefined;
}

/** The open streams of names. Each one ends with its signal, and all that it follows with it. */
const objectNamesStreamsInjectable = getInjectable({
  id: "object-names-streams",

  instantiate: (di): ObjectNamesStreams => {
    const followNameList = di.inject(followNameListInjectable);
    const streams = new Map<string, ObjectNamesStream>();
    const keyOf = (cluster: ClusterData, id: string) => `${cluster.id}/${id}`;

    return {
      open: (cluster, id, signal, send) => {
        const key = keyOf(cluster, id);
        const requests = new Semaphore(maxRequests);
        const followed = new Map<string, AbortController>();

        if (signal.aborted) return;

        streams.set(key, {
          follow: (lists) => {
            const wanted = new Map(lists.map((list) => [keyOfNameList(list), list]));

            for (const [listKey, controller] of followed) {
              if (wanted.has(listKey)) continue;

              controller.abort();
              followed.delete(listKey);
            }

            for (const [listKey, list] of wanted) {
              if (followed.has(listKey)) continue;

              const controller = new AbortController();

              followed.set(listKey, controller);
              void followNameList({
                cluster,
                list,
                requests,
                signal: controller.signal,
                onEvent: (event) => {
                  if (!controller.signal.aborted) send({ ...list, ...event });
                },
              });
            }
          },
        });

        signal.addEventListener(
          "abort",
          () => {
            streams.delete(key);
            for (const controller of followed.values()) controller.abort();
          },
          { once: true },
        );
      },
      get: (cluster, id) => streams.get(keyOf(cluster, id)),
    };
  },
});

export default objectNamesStreamsInjectable;
