/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { apiKubeInjectionToken } from "@freelensapp/kube-api";
import { podApiInjectable } from "@freelensapp/kube-api-specifics";
import { getInjectable } from "@ogre-tools/injectable";

import type { ResourceDescriptor } from "@freelensapp/kube-api";
import type { PodLogsQuery } from "@freelensapp/kube-object";

/**
 * Reads the log of a pod for as long as the container writes it.
 * @param onLines receives the whole lines that arrived together, each with its
 * line break
 * @returns a promise that resolves when the log ends, and rejects when the
 * request fails or is aborted
 */
export type FollowLogs = (
  params: ResourceDescriptor,
  query: PodLogsQuery,
  onLines: (lines: string) => void,
  signal: AbortSignal,
) => Promise<void>;

const followLogsInjectable = getInjectable({
  id: "follow-logs",
  instantiate:
    (di): FollowLogs =>
    async (params, query, onLines, signal) => {
      const path = `${di.inject(podApiInjectable).getUrl(params)}/log`;
      const response = await di
        .inject(apiKubeInjectionToken)
        .getResponse(path, { query: { ...query, follow: true } }, { signal });

      if (!response.ok || !response.body) {
        await response.body?.cancel();

        throw new Error(`Failed to follow the logs: status ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let unfinishedLine = "";

      for (;;) {
        const { done, value } = await reader.read();

        // A line without its line break may have been cut off by a lost
        // connection. It is left for the next request, which brings it whole.
        if (done) {
          return;
        }

        const text = unfinishedLine + decoder.decode(value, { stream: true });
        const end = text.lastIndexOf("\n") + 1;

        unfinishedLine = text.slice(end);

        if (end > 0) {
          onLines(text.slice(0, end));
        }
      }
    },
});

export default followLogsInjectable;
