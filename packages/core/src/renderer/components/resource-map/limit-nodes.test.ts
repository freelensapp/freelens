/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { limitNodes } from "./limit-nodes";

import type { Health } from "./types";

/** Applications of a Service, a Deployment and two ConfigMaps, with what all of them share. */
const appsOf = (count: number, ...shared: string[]) => {
  const names = Array.from({ length: count }, (_, index) => `app-${String(index).padStart(3, "0")}`);

  return names.flatMap((name): [string, string][] => [
    [`service/${name}`, `deployment/${name}`],
    [`deployment/${name}`, `config/${name}`],
    [`deployment/${name}`, `extra/${name}`],
    ...shared.map((id): [string, string] => [`deployment/${name}`, id]),
  ]);
};

const limit = (
  pairs: readonly [string, string][],
  maxNodes: number,
  {
    health = {},
    single = [],
    focusedId,
  }: { health?: Record<string, Health>; single?: string[]; focusedId?: string } = {},
) => {
  const ids = [...new Set([...single, ...pairs.flat()])];

  return limitNodes(
    ids.map((id) => ({ id, health: health[id] ?? "ok" })),
    pairs.map(([source, target]) => ({ source, target })),
    maxNodes,
    focusedId,
  );
};

/** The applications of which only a part is shown. */
const partsOf = (shown: ReadonlySet<string>) =>
  [
    ...Map.groupBy(
      [...shown].filter((id) => id.includes("/app-")),
      (id) => id.split("/")[1],
    ),
  ]
    .filter(([, members]) => members.length !== 4)
    .map(([name]) => name);

describe("the limit of the nodes of a resource map", () => {
  it("shows whole applications and leaves out the others", () => {
    const shown = limit(appsOf(99), 300);

    expect(shown.size).toBe(300);
    expect(partsOf(shown)).toEqual([]);
  });

  it("shows whole applications with what all of them share", () => {
    const shown = limit(appsOf(99, "secret/shared", "account/shared"), 300);

    expect(shown.size).toBe(298);
    expect(partsOf(shown)).toEqual([]);
    expect([...shown].filter((id) => id.endsWith("/shared"))).toHaveLength(2);
  });

  it("shows the applications with problems first, and what is connected before what is not", () => {
    const shown = limit(appsOf(99, "secret/shared"), 9, {
      health: { "config/app-098": "error", "service/app-050": "warning" },
      single: ["alone/a"],
    });

    expect(partsOf(shown)).toEqual([]);
    expect([...shown].sort()).toEqual(
      ["app-050", "app-098"]
        .flatMap((name) => ["config", "deployment", "extra", "service"].map((kind) => `${kind}/${name}`))
        .concat("secret/shared")
        .sort(),
    );
    expect(limit([["a", "b"]], 2, { single: ["0"] })).toEqual(new Set(["a", "b"]));
  });

  it("fills the room that a large group leaves with a smaller one", () => {
    const chain = (name: string, length: number) =>
      Array.from({ length: length - 1 }, (_, index): [string, string] => [`${name}${index}`, `${name}${index + 1}`]);

    expect(limit([...chain("a", 6), ...chain("b", 6), ...chain("c", 3)], 10).size).toBe(9);
  });

  it("shows a part of a group that cannot be divided rather than nothing", () => {
    const chain = Array.from({ length: 50 }, (_, index): [string, string] => [`n${index}`, `n${index + 1}`]);

    expect(limit(chain, 10).size).toBe(10);
  });

  it("shows the focused node in any case, with what is around it", () => {
    const chain = Array.from({ length: 50 }, (_, index): [string, string] => [`n${index}`, `n${index + 1}`]);
    const broken = { "config/app-098": "error" } as const;

    // It is one of the healthy ones, which are left out otherwise.
    expect([...limit(appsOf(99, "secret/shared"), 9, { health: broken, focusedId: "service/app-050" })]).toEqual(
      expect.arrayContaining(["service/app-050", "deployment/app-050", "deployment/app-098", "secret/shared"]),
    );
    // What all of them share is shown with whole applications, the worst first.
    const shared = limit(appsOf(99, "secret/shared"), 9, { health: broken, focusedId: "secret/shared" });

    expect(shared.size).toBe(9);
    expect(partsOf(shared)).toEqual([]);
    expect([...shared]).toEqual(expect.arrayContaining(["secret/shared", "deployment/app-098"]));

    expect([...limit(chain, 5, { focusedId: "n20" })].sort()).toEqual(["n18", "n19", "n20", "n21", "n22"]);
    expect([...limit(chain, 1, { focusedId: "n20" })]).toEqual(["n20"]);
    expect(limit(chain, 5, { focusedId: "gone" }).size).toBe(5);
  });

  it("chooses the same nodes whatever the order of the objects is", () => {
    const pairs = appsOf(99, "secret/shared");

    expect([...limit([...pairs].reverse(), 100)].sort()).toEqual([...limit(pairs, 100)].sort());
  });

  it("takes little time for many objects", () => {
    const start = performance.now();

    limit(appsOf(5000, "secret/shared", "account/shared"), 300);
    // Generous for a slow runner; a quadratic lookup takes minutes.
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});
