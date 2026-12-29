/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { isRequestError } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { delay } from "es-toolkit";
import lensFetchInjectable from "../../../main/fetch/lens-fetch.injectable";
import k8sRequestInjectable from "../../../main/k8s-request.injectable";
import { type NamedKind, type NameList, type NameListEvent, readJsonLines } from "../common/object-names";

import type { Semaphore } from "es-toolkit";

import type { ClusterData } from "../../../main/k8s-request.injectable";

/**
 * The form that `kubectl get` prints. It has only the columns of the objects, the name and the number of the keys among
 * them, and `includeObject=None` leaves out the metadata, whose annotations can hold a whole Secret. There is no other
 * type to fall back to: a server that does not know this one has to refuse.
 */
const headers = { Accept: "application/json;as=Table;g=meta.k8s.io;v=v1" };

const resources: Record<NamedKind, string> = { ConfigMap: "configmaps", Secret: "secrets" };

/** A watch that worked for this long, in milliseconds, has not failed when it ends: the API server ends each one. */
const workingWatch = 60_000;

const retryDelay = (failures: number) => Math.min(60_000, 2_000 * 2 ** (failures - 1));

interface Table {
  readonly kind?: unknown;
  readonly metadata?: { readonly resourceVersion?: string };
  readonly columnDefinitions?: readonly { readonly format?: string }[] | null;
  readonly rows?: readonly { readonly cells: readonly unknown[] }[] | null;
}

/** The status of the answer that a list failed with. It has no message, as the one of the server can quote contents. */
class NameListError extends Error {
  constructor(readonly status: number | undefined) {
    super(status === undefined ? "no answer" : `status ${status}`);
  }

  /** The answer would be the same the next time. */
  get isFinal() {
    return this.status !== undefined && this.status >= 400 && this.status < 500 && ![408, 429].includes(this.status);
  }
}

/** The status for an answer that is no table, which is that of a server that knows it cannot give one. */
const notAcceptable = 406;

/** The place of the name in the rows, which only the first event of a watch tells. */
const nameColumnOf = ({ columnDefinitions }: Table) =>
  columnDefinitions?.findIndex(({ format }) => format === "name") ?? -1;

const namesOf = ({ rows }: Table, column: number) =>
  (rows ?? []).map(({ cells }) => cells[column]).filter((name) => typeof name === "string" && name !== "") as string[];

const isTable = (value: unknown): value is Table => (value as Table | null)?.kind === "Table";

export interface FollowNameListParams {
  readonly cluster: ClusterData;
  readonly list: NameList;
  /** Bounds how many lists are requested at a time. */
  readonly requests: Semaphore;
  readonly signal: AbortSignal;
  readonly onEvent: (event: NameListEvent) => void;
}

/** Lists the names of the objects of a kind in a namespace and follows them until the signal aborts. */
export type FollowNameList = (params: FollowNameListParams) => Promise<void>;

/**
 * Reads the names in main, so that nothing else that the cluster sends gets to a frame: neither the answer of a server
 * that ignores what it was asked for, nor the text of an error.
 */
const followNameListInjectable = getInjectable({
  id: "follow-name-list",

  instantiate: (di): FollowNameList => {
    const k8sRequest = di.inject(k8sRequestInjectable);
    const lensFetch = di.inject(lensFetchInjectable);
    const logger = di.inject(loggerInjectionToken);

    const requestTable = async (cluster: ClusterData, path: string, signal: AbortSignal) => {
      try {
        const answer = await k8sRequest(cluster, path, { headers, signal });

        if (isTable(answer) && nameColumnOf(answer) >= 0) return answer;
      } catch (error) {
        // An answer that is not JSON is no table either, and its error quotes the text.
        if (!(error instanceof SyntaxError)) {
          throw new NameListError(isRequestError(error) ? error.statusCode : undefined);
        }
      }

      throw new NameListError(notAcceptable);
    };

    /** Lists the names and follows them for as long as one watch goes on. */
    const followOnce = async ({ cluster, list, requests, signal, onEvent }: FollowNameListParams) => {
      const path = `/api/v1/namespaces/${encodeURIComponent(list.namespace)}/${resources[list.kind]}?includeObject=None`;

      await requests.acquire();

      let table: Table;

      try {
        table = await requestTable(cluster, path, signal);
      } finally {
        requests.release();
      }

      let column = nameColumnOf(table);

      if (signal.aborted) return;

      onEvent({ type: "listed", names: namesOf(table, column) });

      const query = new URLSearchParams({
        watch: "1",
        // They come about once a minute, so that a connection that is lost without a word can be told from a quiet one.
        allowWatchBookmarks: "true",
        resourceVersion: table.metadata?.resourceVersion ?? "",
      });
      const response = await lensFetch(`/${cluster.id}${path}&${query}`, { headers, signal });

      if (!response.ok || !response.body) {
        response.body?.cancel().catch(() => {});

        return;
      }

      for await (const event of readJsonLines(response.body as ReadableStream<Uint8Array>)) {
        const { type, object } = event as { type?: unknown; object?: unknown };

        // An error, as when the version is too old to go on from, or an object in place of a table.
        if (signal.aborted || !isTable(object)) return;

        const named = nameColumnOf(object);

        if (named >= 0) column = named;

        if (type === "ADDED" || type === "DELETED") {
          for (const name of namesOf(object, column)) onEvent({ type: type === "ADDED" ? "added" : "deleted", name });
        }
      }
    };

    return async (params) => {
      const { cluster, list, signal, onEvent } = params;
      const what = `the names of ${list.kind}s in ${list.namespace} of clusterId=${cluster.id}`;

      for (let failures = 0; !signal.aborted; ) {
        const startedAt = Date.now();

        try {
          await followOnce(params);
        } catch (error) {
          if (signal.aborted) return;

          // Whatever else fails here is the watch, and the names are still those of the last list.
          if (error instanceof NameListError) {
            logger.debug(`[OBJECT-NAMES]: could not list ${what}: ${error.message}`);
            onEvent({ type: "failed" });

            if (error.isFinal) return;
          }
        }

        failures = Date.now() - startedAt >= workingWatch ? 1 : failures + 1;
        // It rejects when the signal aborts.
        await delay(retryDelay(failures), { signal }).catch(() => {});
      }
    };
  },
});

export default followNameListInjectable;
