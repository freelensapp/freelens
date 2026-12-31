/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type BeadJob, doBeadJob } from "./bead-worker";

// Every job is sent when it is done, so that those before it are not lost when the worker is stopped.
self.onmessage = ({ data: jobs }: MessageEvent<readonly BeadJob[]>) => {
  for (const job of jobs) self.postMessage(doBeadJob(job));
};
