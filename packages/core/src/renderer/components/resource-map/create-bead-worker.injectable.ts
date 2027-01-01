/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import BeadLayoutWorker from "./bead-layout.worker?worker";
import { type BeadJob, type CreateBeadWorker, createBeadWorkerInWindow, type DoneBeadJob } from "./bead-worker";

/** Does what takes long for beads in a web worker, which starts with the first job and lives until it is stopped. */
const createBeadWorkerInjectable = getInjectable({
  id: "create-bead-worker",

  instantiate: (di): CreateBeadWorker => {
    const logger = di.inject(loggerInjectionToken);

    return (onDone) => {
      const inWindow = createBeadWorkerInWindow(onDone);
      const waiting = new Map<string, BeadJob>();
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

        started.onmessage = ({ data }: MessageEvent<DoneBeadJob>) => {
          waiting.delete(data.key);
          onDone(data);
        };
        // A map that stops the window is better than one that never shows up.
        started.onerror = ({ message }) => {
          const jobs = [...waiting.values()];

          logger.error("[RESOURCE-MAP]: the worker that places the beads failed", message);
          hasFailed = true;
          stop();
          inWindow.place(jobs);
        };

        return started;
      };

      return {
        place: (jobs) => {
          if (hasFailed) return inWindow.place(jobs);

          for (const job of jobs) waiting.set(job.key, job);
          worker ??= start();
          worker.postMessage(jobs);
        },
        stop,
      };
    };
  },
});

export default createBeadWorkerInjectable;
