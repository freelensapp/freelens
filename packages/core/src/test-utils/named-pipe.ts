/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Make a named pipe with the `mkfifo` of the operating system, as Node cannot
 * make one.
 */
export const makeNamedPipe = (pipePath: string) => {
  execFileSync("mkfifo", [pipePath], { stdio: "ignore" });
};

const probeNamedPipe = () => {
  if (process.platform === "win32") {
    return false;
  }

  const directory = mkdtempSync(path.join(os.tmpdir(), "freelens-named-pipe-"));
  const pipePath = path.join(directory, "probe");

  try {
    makeNamedPipe(pipePath);

    return statSync(pipePath).isFIFO();
  } catch {
    return false;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

/**
 * Whether `makeNamedPipe` works here. It does not on Windows, nor where the
 * runner has no `mkfifo` or a sandbox forbids it, and a test that needs a
 * named pipe is skipped there rather than failed.
 */
export const canMakeNamedPipe = probeNamedPipe();
