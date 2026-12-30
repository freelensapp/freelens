/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { delay } from "es-toolkit";
import { observable, runInAction } from "mobx";
import apiBaseInjectable from "../../../common/k8s-api/api-base.injectable";
import {
  keyOfNameList,
  type NameList,
  type NameListMessage,
  objectNamesPath,
  readJsonLines,
} from "../common/object-names";

import type { ObservableSet } from "mobx";

/** The stream comes from the application itself, so a broken one can be opened again soon. */
const reopenDelay = 2_000;

/** The names of the ConfigMaps and Secrets in some namespaces, which come without anything else of these objects. */
export interface ObjectNames {
  /** Follows these lists, and no longer those of before that are not among them. Without any, nothing is open. */
  readonly follow: (lists: readonly NameList[]) => void;
  /** The names, which are observable. They are unknown until the list arrives, and when it could not be listed. */
  readonly namesOf: (list: NameList) => ReadonlySet<string> | undefined;
  readonly isFailed: (list: NameList) => boolean;
}

export type CreateObjectNames = () => ObjectNames;

const createObjectNamesInjectable = getInjectable({
  id: "create-object-names",

  instantiate: (di): CreateObjectNames => {
    const apiBase = di.inject(apiBaseInjectable);
    const logger = di.inject(loggerInjectionToken);

    return () => {
      const known = observable.map<string, ObservableSet<string> | "failed">([], { deep: false });
      let wanted: ReadonlyMap<string, NameList> = new Map();
      let stream: { readonly controller: AbortController; path?: string } | undefined;

      const receive = (message: NameListMessage) => {
        const key = keyOfNameList(message);

        // It was on its way when the list was no longer wanted.
        if (!wanted.has(key)) return;

        const names = known.get(key);

        runInAction(() => {
          if (message.type === "listed") known.set(key, observable.set(message.names, { deep: false }));
          else if (message.type === "failed") known.set(key, "failed");
          else if (names === undefined || names === "failed") return;
          else if (message.type === "added") names.add(message.name);
          else names.delete(message.name);
        });
      };

      let sending = Promise.resolve();

      /** Tells main what is wanted, one request after the other, so that the last one counts. */
      const send = () => {
        const { controller, path } = stream ?? {};

        // An open stream gets the lists as soon as main has answered.
        if (!controller || !path) return;

        sending = sending.then(async () => {
          if (controller.signal.aborted) return;

          try {
            await apiBase.post(path, { data: [...wanted.values()] as object }, { signal: controller.signal });
          } catch (error) {
            if (!controller.signal.aborted) logger.warn("[OBJECT-NAMES]: could not ask for the names", error);
          }
        });
      };

      const open = async () => {
        const controller = new AbortController();
        const { signal } = controller;
        const opened: NonNullable<typeof stream> = { controller };

        stream = opened;

        while (!signal.aborted) {
          const path = `${objectNamesPath}/${globalThis.crypto.randomUUID()}`;

          try {
            const { ok, status, body } = await apiBase.getResponse(path, undefined, { signal });

            if (!ok || !body) throw new Error(`status ${status}`);

            opened.path = path;
            send();

            for await (const message of readJsonLines(body as ReadableStream<Uint8Array>)) {
              receive(message as NameListMessage);
            }
          } catch (error) {
            if (!signal.aborted) logger.warn("[OBJECT-NAMES]: the stream of the names broke", error);
          }

          opened.path = undefined;
          await delay(reopenDelay, { signal }).catch(() => {});
        }
      };

      return {
        follow: (lists) => {
          const next = new Map(lists.map((list) => [keyOfNameList(list), list]));

          if (next.size === wanted.size && next.keys().every((key) => wanted.has(key))) return;

          wanted = next;
          runInAction(() => {
            for (const key of known.keys()) {
              if (!next.has(key)) known.delete(key);
            }
          });

          if (next.size === 0) {
            stream?.controller.abort();
            stream = undefined;
          } else if (stream) {
            send();
          } else {
            void open();
          }
        },
        namesOf: (list) => {
          const names = known.get(keyOfNameList(list));

          return names === "failed" ? undefined : names;
        },
        isFailed: (list) => known.get(keyOfNameList(list)) === "failed",
      };
    };
  },
});

export default createObjectNamesInjectable;
