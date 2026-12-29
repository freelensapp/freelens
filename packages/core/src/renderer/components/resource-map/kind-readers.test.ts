/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildGraph } from "./build-graph";
import { type KindReaders, type ReaderName, readersOf } from "./kind-readers";
import { reachAround } from "./reach";
import { selectView } from "./select-view";

import type { ResourceMapKind } from "./source";
import type { GraphInput, ResourceMapRelated } from "./types";

const object = (kind: string, apiVersion: string, name: string, { namespace = "shop", ...rest }: any = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: { name, namespace, uid: `${kind}-${namespace}-${name}`, resourceVersion: "1", selfLink: "/" },
    ...rest,
  } as any);

const release = { kind: "Release", apiVersion: "example.com/v1" };
const service = { kind: "Service", apiVersion: "v1" };
const deployment = { kind: "Deployment", apiVersion: "apps/v1" };
const secret = { kind: "Secret", apiVersion: "v1" };

describe("what the kinds on a resource map say about their objects", () => {
  const onFailure = vi.fn();
  const read = (...kinds: ResourceMapKind[]) => readersOf(kinds, onFailure);
  const web = object(release.kind, release.apiVersion, "web");
  const scope = { isWholeCluster: true };

  const build = (kinds: ResourceMapKind[], objects: KubeObject[], input: Partial<GraphInput> = {}) =>
    buildGraph({ objects, readers: read(...kinds), referenceKinds: new Set(), isListed: () => true, ...input });
  const linesOf = (...params: Parameters<typeof build>) =>
    build(...params).edges.map(({ source, label, target }) => `${source} ${label} ${target}`);

  beforeEach(() => {
    onFailure.mockClear();
  });

  it("is nothing without the functions, so that the map uses what it knows by itself", () => {
    const readers = read(release);

    expect(readers.relationsOf(web)).toEqual([]);
    expect(readers.statusOf(web)).toBeUndefined();
    expect(readers.shortStatusOf(web)).toBeUndefined();
    expect(readers.detailOf(web)).toBeUndefined();
    expect(readers.expectsOf(web)).toEqual({});
    expect(readers.isShownAlone(web, scope)).toBe(false);
  });

  it("asks the function of a kind which of its objects are shown without a connection", () => {
    const { mainKinds, isShownAlone } = read(
      deployment,
      { ...service, onlyConnected: true },
      { ...release, onlyConnected: (_, { isWholeCluster }) => !isWholeCluster },
    );

    expect(mainKinds).toEqual([deployment]);
    expect(isShownAlone(web, scope)).toBe(true);
    expect(isShownAlone(web, { isWholeCluster: false })).toBe(false);
    expect(isShownAlone(object("Service", "v1", "web"), scope)).toBe(false);
  });

  describe("when a function fails", () => {
    const fail = () => {
      throw new Error("no spec");
    };
    const cases: [ReaderName, (readers: KindReaders) => unknown, unknown][] = [
      ["onlyConnected", (readers) => readers.isShownAlone(web, scope), false],
      ["relate", (readers) => readers.relationsOf(web), []],
      ["statusOf", (readers) => readers.statusOf(web), undefined],
      ["shortStatusOf", (readers) => readers.shortStatusOf(web), undefined],
      ["detailOf", (readers) => readers.detailOf(web), undefined],
      ["expects", (readers) => readers.expectsOf(web), {}],
    ];

    it.each(cases)("loses only what %s says about the object", (reader, readWith, nothing) => {
      expect(readWith(read(release, { ...release, [reader]: fail }))).toEqual(nothing);
      expect(onFailure).toHaveBeenCalledExactlyOnceWith({ reader, object: web, index: 1, error: new Error("no spec") });
    });

    it.each([
      ["relate", undefined],
      ["relate", Promise.resolve([])],
      ["relate", [{ ref: { ...service, name: undefined } }]],
      ["relate", [undefined]],
      ["relate", [{ ref: { ...service, name: { key: "web" } } }]],
      ["relate", [{ ref: { ...service, name: "web", namespace: 1 } }]],
      ["relate", [{ ref: { ...service, name: "web" }, label: {} }]],
      ["statusOf", { health: "green" }],
      ["statusOf", { health: "ok", status: { phase: "Ready" } }],
      ["shortStatusOf", 3],
      ["detailOf", { version: "1.2.3" }],
      ["expects", undefined],
      ["expects", { after: { what: "Service" } }],
      ["expects", { after: { what: {}, kinds: [service] } }],
      ["expects", { before: { what: "Gateway", kinds: [{ kind: "Gateway" }] } }],
    ] as [ReaderName, unknown][])("takes one for failed when %s returns %j", (reader, value) => {
      const readWith = cases.find(([name]) => name === reader)?.[1];

      expect(readWith?.(read({ ...release, [reader]: () => value }))).toEqual(
        reader === "relate" ? [] : reader === "expects" ? {} : undefined,
      );
      expect(onFailure).toHaveBeenCalledOnce();
    });

    it("takes an empty text and no status for none", () => {
      const readers = read({
        ...release,
        statusOf: () => undefined,
        detailOf: () => "",
        shortStatusOf: () => null as never,
      });

      expect([readers.statusOf(web), readers.detailOf(web), readers.shortStatusOf(web)]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
      expect(onFailure).not.toHaveBeenCalled();
    });
  });

  describe("when a kind has several entries", () => {
    it("shows all of its objects when one of them asks for it", () => {
      const connected = { ...release, onlyConnected: true };
      const decided = { ...release, onlyConnected: () => false };

      expect(read(connected, release).mainKinds).toHaveLength(1);
      expect(read(connected, connected).mainKinds).toHaveLength(0);
      expect(read(connected, decided).isShownAlone(web, scope)).toBe(true);
    });

    it("adds up the relations", () => {
      const to = (name: string) => ({ ref: { ...service, name } });

      expect(
        read({ ...release, relate: () => [to("a")] }, { ...release, relate: () => [to("b")] })
          .relationsOf(web)
          .map(({ ref }) => ref.name),
      ).toEqual(["a", "b"]);
    });

    it("takes the last status and the last texts, and the ones before them when there are none", () => {
      const first: ResourceMapKind = {
        ...release,
        statusOf: () => ({ health: "ok" }),
        shortStatusOf: () => "II",
        detailOf: () => "v1",
      };
      const last: ResourceMapKind = {
        ...release,
        statusOf: () => ({ health: "error", status: "Stalled" }),
        shortStatusOf: () => undefined,
        detailOf: () => "v2",
      };
      const readers = read(first, last);

      expect(readers.statusOf(web)).toEqual({ health: "error", status: "Stalled" });
      expect(readers.shortStatusOf(web)).toBe("II");
      expect(readers.detailOf(web)).toBe("v2");
    });

    it("takes the status before the last one, when that one leaves the object to the others", () => {
      const last: ResourceMapKind = { ...release, statusOf: () => undefined };

      expect(read({ ...release, statusOf: () => ({ health: "warning" }) }, last).statusOf(web)?.health).toBe("warning");
      expect(onFailure).not.toHaveBeenCalled();
    });

    it("takes the first expectation on each side", () => {
      const expects = (what: string) => ({ what, kinds: [service] });
      const readers = read(
        { ...release, expects: () => ({ after: expects("Service") }) },
        { ...release, expects: () => ({ before: expects("Source"), after: expects("Route") }) },
      );

      expect(readers.expectsOf(web)).toEqual({ before: expects("Source"), after: expects("Service") });
    });
  });

  describe("on the graph", () => {
    const relating = (...related: ResourceMapRelated[]): ResourceMapKind => ({ ...release, relate: () => related });

    it("connects an object with what it names, in either direction", () => {
      const kinds = [
        relating(
          { ref: { ...service, name: "web", namespace: "shop" }, label: "manages" },
          { ref: { ...deployment, name: "web", namespace: "shop" }, direction: "from" },
        ),
      ];

      expect(linesOf(kinds, [web, object("Service", "v1", "web"), object("Deployment", "apps/v1", "web")])).toEqual([
        "example.com/Release/shop/web manages /Service/shop/web",
        "apps/Deployment/shop/web is connected with example.com/Release/shop/web",
      ]);
    });

    it("draws what does not exist only when its kind was listed, and is not one that the map hides", () => {
      const kinds = [relating({ ref: { ...service, name: "gone", namespace: "shop" } })];
      const placeholdersOf = (input: Partial<GraphInput>) =>
        [...build(kinds, [web], input).nodes.values()].flatMap(({ name, placeholder }) =>
          placeholder ? [`${name} ${placeholder}`] : [],
        );

      expect(placeholdersOf({})).toEqual(["gone missing"]);
      expect(placeholdersOf({ isListed: () => false })).toEqual([]);
      expect(placeholdersOf({ hiddenKinds: new Set(["/Service"]) })).toEqual([]);
      expect(placeholdersOf({ isListed: () => false, referenceKinds: new Set(["/Service"]) })).toEqual([
        "gone reference",
      ]);
    });

    it("finds an object in no namespace that is named with an empty one", () => {
      const node = object("Node", "v1", "one", { namespace: undefined });

      Reflect.deleteProperty(node.metadata, "namespace");

      expect(
        linesOf([relating({ ref: { kind: "Node", apiVersion: "v1", name: "one", namespace: "" } })], [web, node]),
      ).toEqual(["example.com/Release/shop/web is connected with /Node//one"]);
    });

    it("does not take the text of a relation for what the map knows, nor lets it take its place", () => {
      const pods = ["1", "2"].map((name) => object("Pod", "v1", name));
      const owner = object("Deployment", "apps/v1", "web");
      const related = (label: string) =>
        pods.map((pod) => ({ ref: { kind: "Pod", apiVersion: "v1", name: pod.getName(), namespace: "shop" }, label }));
      const options = { hiddenKinds: new Set<string>(), expanded: new Set<string>(), maxNodes: 300 };

      // Not its owner, so the pods stay single and are nothing that it owns.
      const described = build([relating(...related("owns"))], [web, ...pods]);

      expect(selectView(described, options).nodes).toHaveLength(3);
      expect(reachAround(described, ["example.com/Release/shop/web"], "owned").nodes.size).toBe(1);

      for (const pod of pods) {
        pod.metadata.ownerReferences = [{ ...deployment, name: "web", uid: owner.getId() }];
      }

      const known = build([{ ...deployment, relate: () => related("runs") }], [owner, ...pods]);

      expect(known.edges.map(({ label }) => label)).toEqual(["owns", "owns"]);
    });

    it("shows the status and the texts of the kind, and those of the application where it has none", () => {
      const scaled = object("Deployment", "apps/v1", "web", {
        spec: { replicas: 2, template: { spec: { containers: [{ image: "web:v1" }] } } },
        status: { readyReplicas: 1 },
      });
      const nodeOf = (entry: Partial<ResourceMapKind>) =>
        build([{ ...deployment, ...entry }], [scaled]).nodes.get("apps/Deployment/shop/web");

      expect(nodeOf({})).toMatchObject({ health: "warning", status: "1/2 ready", shortStatus: "1/2", detail: "v1" });
      expect(
        nodeOf({
          statusOf: () => ({ health: "unknown", status: "Suspended" }),
          shortStatusOf: () => "II",
          detailOf: () => undefined,
        }),
      ).toMatchObject({ health: "unknown", status: "Suspended", shortStatus: "II", detail: "v1" });
    });

    it("draws a ConfigMap or a Secret that a kind names by its name", () => {
      const { nodes } = build([relating({ ref: { ...secret, name: "values", namespace: "shop" } })], [web], {
        referenceKinds: new Set(["/Secret"]),
        isListed: (kind) => kind !== "/Secret",
      });

      expect(nodes.get("/Secret/shop/values")).toMatchObject({ placeholder: "reference" });
    });
  });
});
