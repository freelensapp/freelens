/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { parseQuantity, sameResourceLists } from "./resource-lists";

describe("parseQuantity", () => {
  it.each([
    ["1", 1],
    ["0.5", 0.5],
    [".5", 0.5],
    ["500m", 0.5],
    ["250u", 0.00025],
    ["10n", 1e-8],
    ["2k", 2000],
    ["1M", 1e6],
    ["1G", 1e9],
    ["1E", 1e18],
    ["1Ki", 1024],
    ["128Mi", 128 * 1024 ** 2],
    ["1.5Gi", 1.5 * 1024 ** 3],
    ["1e3", 1000],
    ["1E3", 1000],
    ["1.5e-3", 0.0015],
    ["+2", 2],
  ])("parses %s", (quantity, value) => {
    expect(parseQuantity(quantity)).toBeCloseTo(value, 12);
  });

  it.each(["", "m", "1x", "1Mi5", "abc", "1.2.3"])("rejects %j", (quantity) => {
    expect(parseQuantity(quantity)).toBeUndefined();
  });
});

describe("sameResourceLists", () => {
  it("finds lists with the same quantities in other notations the same", () => {
    expect(sameResourceLists({ cpu: "0.5", memory: "1Gi" }, { cpu: "500m", memory: "1073741824" })).toBe(true);
  });

  it("finds lists with another quantity different", () => {
    expect(sameResourceLists({ cpu: "100m", memory: "64Mi" }, { cpu: "150m", memory: "64Mi" })).toBe(false);
  });

  it("finds a resource that only one list names different", () => {
    expect(sameResourceLists({ cpu: "100m" }, { cpu: "100m", memory: "64Mi" })).toBe(false);
    expect(sameResourceLists({ cpu: "100m", memory: "64Mi" }, { cpu: "100m" })).toBe(false);
  });

  it("finds a resource of zero that only one list names the same", () => {
    expect(sameResourceLists({ cpu: "100m" }, { cpu: "100m", memory: "0" })).toBe(true);
  });

  it("finds missing and empty lists the same", () => {
    expect(sameResourceLists(undefined, undefined)).toBe(true);
    expect(sameResourceLists(undefined, {})).toBe(true);
    expect(sameResourceLists({ cpu: "100m" }, undefined)).toBe(false);
  });

  it("adds up the expected lists", () => {
    expect(sameResourceLists([{ cpu: "100m", memory: "64Mi" }, { cpu: "250m" }], { cpu: "350m", memory: "64Mi" })).toBe(
      true,
    );
    expect(sameResourceLists([{ cpu: "100m" }, undefined], { cpu: "100m" })).toBe(true);
    expect(sameResourceLists([{ cpu: "100m" }, { cpu: "250m" }], { cpu: "100m" })).toBe(false);
  });

  it("compares quantities it cannot parse as text", () => {
    expect(sameResourceLists({ "example.com/gpu": "a" }, { "example.com/gpu": "a" })).toBe(true);
    expect(sameResourceLists({ "example.com/gpu": "a" }, { "example.com/gpu": "b" })).toBe(false);
  });
});
