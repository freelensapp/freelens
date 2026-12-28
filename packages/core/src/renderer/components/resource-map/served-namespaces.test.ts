/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { servedNamespacesOf } from "./served-namespaces";

import type { GraphNode, ResourceGraph } from "./types";

/** A graph of `Kind/name` nodes, from the lines between them. A namespace goes before the kind, as in `shop:Claim/a`. */
const graphOf = (...pairs: [string, string?][]): ResourceGraph => ({
  nodes: new Map(
    pairs.flat().flatMap((id): [string, GraphNode][] => {
      if (id === undefined) return [];

      const [kind, name] = id.split("/");
      const namespace = kind.includes(":") ? kind.split(":")[0] : undefined;

      return [[id, { id, kind, name, namespace, apiVersion: "v1", health: "ok" }]];
    }),
  ),
  edges: pairs.flatMap(([source, target]) => (target ? [{ source, target, label: "uses" }] : [])),
});
const servedOf = (...pairs: [string, string?][]) => Object.fromEntries(servedNamespacesOf(graphOf(...pairs)));

describe("the namespace that an object in none stands with on a resource map", () => {
  it("is the only one that it serves, also over others, and none for what several share", () => {
    expect(
      servedOf(
        ["one:Claim/a", "Volume/a"],
        ["two:Claim/b", "Volume/b"],
        ["Volume/a", "Class/shared"],
        ["Volume/b", "Class/shared"],
        ["Volume/b", "Class/own"],
      ),
    ).toEqual({ "Volume/a": "one", "Volume/b": "two", "Class/own": "two" });
  });

  it("does not depend on how far away the namespaces are", () => {
    // The role is right after an object of one namespace, and after another one over a cluster binding.
    expect(
      servedOf(
        ["one:Account/a", "ClusterBinding/a"],
        ["ClusterBinding/a", "Role/view"],
        ["two:Binding/b", "Role/view"],
      ),
    ).toEqual({ "ClusterBinding/a": "one" });
  });

  it("is that of the bindings of a group, which nothing leads to", () => {
    expect(
      servedOf(["Group/dev", "one:Binding/a"], ["Group/ops", "one:Binding/a"], ["Group/ops", "two:Binding/b"]),
    ).toEqual({ "Group/dev": "one" });
    expect(
      servedOf(["Group/dev", "ClusterBinding/both"], ["one:Account/a", "ClusterBinding/both"], ["Group/ops", "Role/x"]),
    ).toEqual({ "Group/dev": "one", "ClusterBinding/both": "one" });
  });

  it("is none for the admins of the cluster, and for their role when an account of a namespace has it too", () => {
    const admins: [string, string][] = [
      ["Group/admins", "ClusterBinding/admins"],
      ["ClusterBinding/admins", "Role/admin"],
    ];

    expect(servedOf(...admins)).toEqual({});
    expect(
      servedOf(
        ...admins,
        ["one:Account/operator", "ClusterBinding/operator"],
        ["ClusterBinding/operator", "Role/admin"],
      ),
    ).toEqual({ "ClusterBinding/operator": "one" });
  });

  it("is none for an object without a connection, and for objects that lead to each other in a circle", () => {
    expect(servedOf(["Class/alone"], ["Thing/a", "Thing/b"], ["Thing/b", "Thing/a"])).toEqual({});
  });
});
