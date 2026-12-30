/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// A child Node registers a listener of signal-exit, the library that
// proper-lockfile loads, optionally after installing the guard, and then hits
// a breakpoint trap the way a fatal check of V8 does.
const child = `
import { createRequire } from "node:module";
import { writeSync } from "node:fs";

const [guardUrl, signalExitPath, mode] = process.argv.slice(1);

if (mode === "guarded") {
  (await import(guardUrl)).installFaultSignalGuard();
}

createRequire(signalExitPath)(signalExitPath)(() => writeSync(1, "exit handler ran\\n"));

// The guard removes a listener one tick after it is added.
await new Promise((resolve) => setTimeout(resolve, 0));

writeSync(1, "trap\\n");
%SystemBreak();
`;

const guardUrl = new URL("../fault-signal-guard.ts", import.meta.url).href;
const signalExitPath = createRequire(createRequire(import.meta.url).resolve("proper-lockfile")).resolve("signal-exit");

interface Outcome {
  signal: NodeJS.Signals | null;
  stdout: string;
  timedOut: boolean;
}

const run = (mode: "guarded" | "unguarded", timeout: number) =>
  new Promise<Outcome>((resolve, reject) => {
    const proc = spawn(
      process.execPath,
      ["--allow-natives-syntax", "--input-type=module", "-e", child, guardUrl, signalExitPath, mode],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let stdout = "";
    let timedOut = false;

    // A spinning process never gets back to its event loop, and signal-exit
    // listens to SIGTERM too, so only SIGKILL stops it.
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, timeout);

    proc.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    proc.on("error", reject);
    proc.on("close", (_code, signal) => {
      clearTimeout(timer);
      resolve({ signal, stdout, timedOut });
    });
  });

describe.skipIf(process.platform === "win32")("a breakpoint trap with a listener of signal-exit", () => {
  it("kills the process on SIGTRAP with the guard installed", { timeout: 15_000 }, async () => {
    const outcome = await run("guarded", 10_000);

    expect(outcome).toEqual({ signal: "SIGTRAP", stdout: "trap\n", timedOut: false });
  });

  // On x64 the trap instruction is not run again after the handler returns,
  // so the process does not spin there.
  it.skipIf(process.arch !== "arm64")("spins without the guard", { timeout: 15_000 }, async () => {
    const outcome = await run("unguarded", 3_000);

    expect(outcome).toEqual({ signal: "SIGKILL", stdout: "trap\n", timedOut: true });
  });
});
