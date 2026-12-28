/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { type FindableObjectsParams, findObjects, objectIndexOf } from "./find-objects";
import { nodeId } from "./object-ref";

import type { GraphNode, ResourceGraph } from "./types";

const apiVersions: Partial<Record<string, string>> = { Deployment: "apps/v1", ReplicaSet: "apps/v1" };

/** A graph of objects such as `Deployment shop/web`. */
const graphOf = (...objects: string[]): ResourceGraph => ({
  nodes: new Map(
    objects.map((object) => {
      const [, kind, namespace, name] = /^(\w+) (?:(.+)\/)?(.+)$/.exec(object) as RegExpExecArray;
      const ref = { kind, apiVersion: apiVersions[kind] ?? "v1", name, namespace };

      return [nodeId(ref), { ...ref, id: nodeId(ref), health: "ok" } satisfies GraphNode];
    }),
  ),
  edges: [],
});

const find = (graph: ResourceGraph, text: string, limit = 50, params: Partial<FindableObjectsParams> = {}) => {
  const { found, count } = findObjects(objectIndexOf({ graph, hiddenKinds: new Set(), ...params }), text, limit);

  return {
    count,
    found: found.map(({ kind, namespace, name }) => `${kind} ${namespace ? `${namespace}/` : ""}${name}`),
  };
};

const shop = graphOf(
  "Pod shop/web-abc-1",
  "Secret shop/deploy-web",
  "Service shop/web",
  "Deployment staging/web",
  "Deployment shop/web",
  "Deployment shop/web-10",
  "Deployment shop/web-9",
  "Deployment shop/api-web",
  "Deployment shop/cobweb",
  "PersistentVolumeClaim shop/data",
  "ServiceAccount web/default",
  "Namespace shop",
);

describe("finding an object of a resource map", () => {
  it("finds objects by their names, the best matches first", () => {
    expect(find(shop, "web").found).toEqual([
      "Deployment shop/web",
      "Deployment staging/web",
      "Service shop/web",
      "Deployment shop/web-9",
      "Deployment shop/web-10",
      "Pod shop/web-abc-1",
      "Deployment shop/api-web",
      "Secret shop/deploy-web",
      "Deployment shop/cobweb",
    ]);
  });

  it("finds them by the kind and the name together, in any order, and as kubectl prints them", () => {
    const found = find(shop, "deploy web").found;

    expect(found.slice(0, 2)).toEqual(["Deployment shop/web", "Deployment staging/web"]);
    expect(found).not.toContain("Service shop/web");
    expect(find(shop, " Web  DEPLOY ").found).toEqual(found);
    expect(find(shop, "pod/web-abc-1").found).toEqual(["Pod shop/web-abc-1"]);
  });

  it("finds a kind by its beginning, by its parts and by the letters on its beads", () => {
    for (const text of ["persistent", "claim", "pvc"]) {
      expect(find(shop, text).found).toEqual(["PersistentVolumeClaim shop/data"]);
    }

    expect(find(shop, "svc").found).toEqual(["Service shop/web"]);
    // A kind that is meant comes before one that only begins alike.
    expect(find(shop, "service").found).toEqual(["Service shop/web", "ServiceAccount web/default"]);
    expect(find(shop, "dat", 50, { shortNames: new Map([["/Namespace", "DAT"]]) }).found).toEqual([
      "Namespace shop",
      "PersistentVolumeClaim shop/data",
    ]);
  });

  it("tells objects of the same name apart by their namespace, which alone finds nothing", () => {
    expect(find(shop, "deploy web staging").found).toEqual(["Deployment staging/web"]);
    expect(find(shop, "staging").found).toEqual([]);
    expect(find(shop, "shop").found).toEqual(["Namespace shop"]);
  });

  it("finds nothing for a text that no object has", () => {
    expect(find(shop, "nothing")).toEqual({ found: [], count: 0 });
    expect(find(shop, "web nothing")).toEqual({ found: [], count: 0 });
  });

  it("gives only the first ones and says how many there are, also without a text", () => {
    expect(find(shop, "web", 2)).toEqual({ found: ["Deployment shop/web", "Deployment staging/web"], count: 9 });
    expect(find(shop, "", 1)).toEqual({ found: ["Deployment shop/api-web"], count: 12 });
    expect(find(shop, "  ", 1).count).toBe(12);
  });

  it("leaves out what is never on the map", () => {
    const graph = graphOf("Deployment shop/web", "ReplicaSet shop/web-abc", "Pod shop/web-abc-1");

    expect(
      find(graph, "web", 50, {
        hiddenKinds: new Set(["apps/ReplicaSet"]),
        excluded: new Set(["/Pod/shop/web-abc-1"]),
      }).found,
    ).toEqual(["Deployment shop/web"]);
  });
});
