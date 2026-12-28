/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import BeadLayoutWorker from "./bead-layout.worker?worker";
import { type CreateBeadWorker, createBeadWorkerInWindow, type PlacedGroup } from "./bead-worker";

import type { BeadGroup } from "./bead-layout";

/** Places beads in a web worker, which starts with the first group and lives until it is stopped. */
const createBeadWorkerInjectable = getInjectable({
  id: "create-bead-worker",

  instantiate: (di): CreateBeadWorker => {
    const logger = di.inject(loggerInjectionToken);

    return (onPlaced) => {
      const inWindow = createBeadWorkerInWindow(onPlaced);
      const waiting = new Map<string, BeadGroup>();
      let worker: Worker | undefined;
      let hasFailed = false;

      const stop = () => {
        // A message that is on its way already does not arrive anymore either.
        if (worker) worker.onmessage = worker.onerror = null;
        worker?.terminate();
        worker = undefined;
        waiting.clear();
        inWindow.stop();
      };
      const start = () => {
        const started = new BeadLayoutWorker();

        started.onmessage = ({ data }: MessageEvent<PlacedGroup>) => {
          waiting.delete(data.key);
          onPlaced(data);
        };
        // A map that stops the window is better than one that never shows up.
        started.onerror = ({ message }) => {
          const groups = [...waiting.values()];

          logger.error("[RESOURCE-MAP]: the worker that places the beads failed", message);
          hasFailed = true;
          stop();
          inWindow.place(groups);
        };

        return started;
      };

      return {
        place: (groups) => {
          if (hasFailed) return inWindow.place(groups);

          for (const group of groups) waiting.set(group.key, group);
          worker ??= start();
          worker.postMessage(groups);
        },
        stop,
      };
    };
  },
});

export default createBeadWorkerInjectable;
