/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { cpuUnitsToNumber } from "./convertCpu";

describe("cpuUnitsToNumber", () => {
  it.each([
    ["1", 1],
    ["0.5", 0.5],
    ["500m", 0.5],
    ["250000u", 0.25],
    ["100000000n", 0.1],
    ["2k", 2e3],
    ["2M", 2e6],
    ["2G", 2e9],
    ["2T", 2e12],
    ["2P", 2e15],
    ["2E", 2e18],
    ["1e3", 1e3],
  ])("converts %s to %d cores", (value, cores) => {
    expect(cpuUnitsToNumber(value)).toBeCloseTo(cores);
  });

  it.each(["", "abc", "1x"])("returns undefined for %j", (value) => {
    expect(cpuUnitsToNumber(value)).toBeUndefined();
  });
});
