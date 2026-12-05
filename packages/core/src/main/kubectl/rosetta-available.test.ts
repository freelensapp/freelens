/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import execFileInjectable from "../../common/fs/exec-file.injectable";
import platformInjectable from "../../common/vars/platform.injectable";
import processArchInjectable from "../../common/vars/process-arch.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import isRosettaAvailableInjectable from "./rosetta-available.injectable";

import type { ExecFile, ExecFileError } from "../../common/fs/exec-file.injectable";

describe("isRosettaAvailable", () => {
  let platform: "darwin" | "linux" | "win32";
  let processArch: string;
  let probeSucceeds: boolean;
  let probes: string[][];

  const instantiate = () => {
    const di = getDiForUnitTesting();

    di.override(platformInjectable, () => platform);
    di.override(processArchInjectable, () => processArch);
    di.override(
      execFileInjectable,
      () =>
        (async (filePath: string, argsOrOptions?: string[] | object) => {
          probes.push([filePath, ...(Array.isArray(argsOrOptions) ? argsOrOptions : [])]);

          return probeSucceeds
            ? { callWasSuccessful: true, response: "" }
            : { callWasSuccessful: false, error: { stderr: "" } as ExecFileError };
        }) as ExecFile,
    );

    // The injectable and every dependency it injects declare side effects.
    di.permitSideEffects();

    return di.inject(isRosettaAvailableInjectable);
  };

  beforeEach(() => {
    platform = "darwin";
    processArch = "arm64";
    probeSucceeds = true;
    probes = [];
  });

  it("translates a tiny binary to prove Rosetta 2 works", async () => {
    expect(await instantiate()()).toBe(true);
    expect(probes).toEqual([["/usr/bin/arch", "-x86_64", "/usr/bin/true"]]);
  });

  it("reports Rosetta 2 unavailable when the translation fails", async () => {
    probeSucceeds = false;

    expect(await instantiate()()).toBe(false);
  });

  it("answers without probing on an Intel Mac", async () => {
    processArch = "x64";

    expect(await instantiate()()).toBe(false);
    expect(probes).toEqual([]);
  });

  it("answers without probing on another platform", async () => {
    platform = "linux";

    expect(await instantiate()()).toBe(false);
    expect(probes).toEqual([]);
  });

  it("probes once per process", async () => {
    const isRosettaAvailable = instantiate();

    expect(await isRosettaAvailable()).toBe(true);
    expect(await isRosettaAvailable()).toBe(true);
    expect(probes).toHaveLength(1);
  });
});
