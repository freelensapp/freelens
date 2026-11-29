/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Sets the Node globals (process, Buffer, global) the full renderer's
// Node-targeted code reads at module load. Imported first in the boot entry so
// they exist before any renderer module evaluates.

import { Buffer } from "buffer";
import { vol } from "memfs";
import process from "process";
import { getFrameClusterId } from "./web-frame.ts";

// Seed the in-memory fs with base directories so code that touches /tmp or the
// home directory (via the memfs-backed fs stub) does not ENOENT at load.
try {
  vol.mkdirSync("/tmp", { recursive: true });
  vol.mkdirSync("/home/user", { recursive: true });
} catch {
  /* already present */
}

const g = globalThis as unknown as Record<string, unknown>;

g.global ??= globalThis;
g.Buffer ??= Buffer;

// index.html puts a bare `{ env: {} }` in place for the modules that read
// `process` as they load. Upgrade it to the real polyfill (nextTick, platform,
// ...), keeping whatever that early object already carries.
const early = g.process as Record<string, unknown> | undefined;

g.process = early && typeof early.nextTick !== "function" ? Object.assign(process, early) : (early ?? process);

const proc = g.process as { env?: Record<string, string>; isMainFrame?: boolean };
proc.env ??= {};
proc.env.NODE_ENV ??= "production";

// Electron sets process.isMainFrame; the renderer's bootstrap uses it to choose
// the root frame (catalog/welcome) vs a per-cluster frame. See ./web-frame.ts
// for what a frame is in the web app.
proc.isMainFrame = getFrameClusterId() === undefined;

g.setImmediate ??= (fn: (...a: unknown[]) => void, ...args: unknown[]) => globalThis.setTimeout(fn, 0, ...args);
g.clearImmediate ??= (id: unknown) => globalThis.clearTimeout(id as number);
