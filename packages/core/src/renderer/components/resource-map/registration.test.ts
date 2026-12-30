/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { checkResourceMapRegistration, withRegisteredKinds } from "./registration";

const gateway = { kind: "Gateway", apiVersion: "gateway.networking.k8s.io/v1" };
const service = { kind: "Service", apiVersion: "v1" };

describe("a registration for the resource maps", () => {
  const check = (registration: unknown) => () => checkResourceMapRegistration(registration);
  const checkEntry = (fields: object) => check({ maps: ["network"], kinds: [service, { ...gateway, ...fields }] });

  it("is accepted with everything that a kind can say about itself, or with nothing", () => {
    expect(check({ maps: [], kinds: [] })).not.toThrow();
    expect(
      checkEntry({
        onlyConnected: true,
        shortName: "GW",
        lane: { before: service },
        relate: () => [],
        statusOf: () => ({ health: "ok" }),
        shortStatusOf: () => undefined,
        detailOf: undefined,
        expects: () => ({}),
      }),
    ).not.toThrow();
    expect(checkEntry({ onlyConnected: () => true })).not.toThrow();
  });

  it.each([
    ["nothing", undefined, "it is not a registration object"],
    ["an array", [], "it is not a registration object"],
    ["no maps", { kinds: [] }, '"maps" is not an array'],
    ["no kinds", { maps: ["network"] }, '"kinds" is not an array'],
    ["an unknown map", { maps: ["network", "overview"], kinds: [] }, 'there is no map "overview"'],
    ["a kind that is none", { maps: ["network"], kinds: ["Gateway"] }, 'kinds[0] has no "kind"'],
    ["a kind without a version", { maps: ["network"], kinds: [service, { kind: "Gateway" }] }, "kinds[1] has no"],
  ])("is rejected with %s", (_, registration, reason) => {
    expect(check(registration)).toThrow(reason);
  });

  it.each([
    ["relate", [], '"relate" of kinds[1] (Gateway) is not a function'],
    ["onlyConnected", "yes", '"onlyConnected" of kinds[1] (Gateway) is not a function'],
    ["shortName", 2, '"shortName" of kinds[1] (Gateway) is not a text'],
    ["lane", "Service", '"lane" of kinds[1] (Gateway) is not one of'],
    ["lane", {}, "is not one of"],
    ["lane", { before: { kind: "Service" } }, "is not one of"],
    ["lane", { before: service, after: service }, "is not one of"],
    ["lane", { above: service }, "is not one of"],
  ])("is rejected with %s of a kind as %j", (field, value, reason) => {
    expect(checkEntry({ [field]: value })).toThrow(reason);
  });

  it("adds its functions and a lane to a kind of the application, which decides how that one is shown", () => {
    const relate = () => [];
    const lane = { before: gateway };
    const added = { ...service, onlyConnected: false, shortName: "X", lane, relate };

    expect(withRegisteredKinds([{ ...service, onlyConnected: true }], [added, gateway])).toEqual([
      { ...service, onlyConnected: true },
      { ...service, onlyConnected: true, lane, relate },
      gateway,
    ]);
  });
});
