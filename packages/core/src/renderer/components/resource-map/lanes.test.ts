/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { addToLanes, defaultLanes, type ResourceMapLane, type ResourceMapLanePlace } from "./lanes";

const ref = (kind: string) => ({ kind, apiVersion: "example.com/v1" });
const ingress = { kind: "Ingress", apiVersion: "networking.k8s.io/v1" };
const service = { kind: "Service", apiVersion: "v1" };

describe("the lanes of the kinds that say where they belong", () => {
  const lanes: ResourceMapLane[] = [{ title: "In", kinds: [ingress] }, { kinds: [service] }];
  const add = (...places: [string, ResourceMapLanePlace?][]) =>
    addToLanes(
      lanes,
      places.map(([kind, lane]) => ({ ...ref(kind), lane })),
    ).map(({ kinds }) => kinds.map(({ kind }) => kind).join(" "));

  it("are those of another kind, or their own before or after it", () => {
    expect(
      add(["Gateway", { with: ingress }], ["Route", { before: service }], ["Function", { after: service }]),
    ).toEqual(["Ingress Gateway", "Route", "Service", "Function"]);
    expect(addToLanes(lanes, [{ ...ref("Gateway"), lane: { with: ingress } }])[0].title).toBe("In");
  });

  it("are shared by the kinds with the same place", () => {
    expect(add(["HTTPRoute", { before: service }], ["TCPRoute", { before: service }])).toEqual([
      "Ingress",
      "HTTPRoute TCPRoute",
      "Service",
    ]);
  });

  it("can be next to a kind that comes later in the list", () => {
    expect(add(["ListenerSet", { before: ref("HTTPRoute") }], ["HTTPRoute", { before: service }])).toEqual([
      "Ingress",
      "ListenerSet",
      "HTTPRoute",
      "Service",
    ]);
  });

  it("are left to the relations without a place, or next to a kind that is in no lane", () => {
    expect(
      add(
        ["Alone"],
        ["Lost", { with: ref("Nowhere") }],
        ["One", { after: ref("Two") }],
        ["Two", { after: ref("One") }],
      ),
    ).toEqual(["Ingress", "Service"]);
  });

  it("do not move a kind that is in one already, and leave the given ones as they are", () => {
    const before = JSON.stringify(defaultLanes);

    expect(addToLanes(defaultLanes, [{ ...service, lane: { before: ingress } }])).toEqual(defaultLanes);
    addToLanes(defaultLanes, [{ ...ref("Gateway"), lane: { with: ingress } }]);
    expect(JSON.stringify(defaultLanes)).toBe(before);
  });
});
