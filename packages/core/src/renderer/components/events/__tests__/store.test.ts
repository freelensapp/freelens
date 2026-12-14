/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeEvent, Node, Pod } from "@freelensapp/kube-object";
import { noop } from "@freelensapp/utilities";
import { beforeEach, describe, expect, it } from "vitest";
import { EventStore } from "../store";

import type { KubeEventApi } from "@freelensapp/kube-api";
import type { ObjectReference } from "@freelensapp/kube-object";

import type { EventStoreDependencies } from "../store";

const dependencies = {
  getPodById: () => undefined,
  context: {
    allNamespaces: ["default"],
    contextNamespaces: ["default"],
    hasSelectedAll: true,
    isGlobalWatchEnabled: () => true,
    isLoadingAll: () => true,
  },
  logger: { debug: noop, error: noop, info: noop, silly: noop, warn: noop },
} as Partial<EventStoreDependencies> as EventStoreDependencies;

function createNode(name: string, uid: string): Node {
  return new Node({
    apiVersion: "v1",
    kind: "Node",
    metadata: { name, resourceVersion: "1", uid, selfLink: `/api/v1/nodes/${name}` },
  });
}

function createEvent(name: string, involvedObject: Partial<ObjectReference>): KubeEvent {
  return new KubeEvent({
    apiVersion: "v1",
    kind: "Event",
    metadata: {
      name,
      namespace: "default",
      resourceVersion: "1",
      uid: `${name}-uid`,
      selfLink: `/api/v1/namespaces/default/events/${name}`,
    },
    involvedObject: involvedObject as Required<ObjectReference>,
  });
}

const node = createNode("node-1", "node-1-real-uid");

describe("EventStore.getEventsByObject", () => {
  let store: EventStore;

  beforeEach(() => {
    store = new EventStore(dependencies, { objectConstructor: KubeEvent } as Partial<KubeEventApi> as KubeEventApi);
  });

  const eventNames = (events: KubeEvent[]) => events.map((event) => event.getName()).sort();

  describe("for a Node", () => {
    beforeEach(() => {
      store.items.replace([
        createEvent("uid-is-name", { kind: "Node", name: "node-1", uid: "node-1" }),
        createEvent("uid-is-real-uid", { kind: "Node", name: "node-1", uid: "node-1-real-uid" }),
        createEvent("no-uid", { kind: "Node", name: "node-1" }),
        createEvent("empty-uid", { kind: "Node", name: "node-1", uid: "" }),
        createEvent("other-node-uid-is-name", { kind: "Node", name: "node-2", uid: "node-2" }),
        createEvent("other-node-uid-is-real-uid", { kind: "Node", name: "node-2", uid: "node-2-real-uid" }),
        createEvent("other-node-no-uid", { kind: "Node", name: "node-2" }),
        createEvent("pod-named-like-the-node", {
          kind: "Pod",
          name: "node-1",
          namespace: "default",
          uid: "node-1",
        }),
      ]);
    });

    it("returns the events whose uid is the node's name, its real UID or nothing", () => {
      expect(eventNames(store.getEventsByObject(node))).toEqual([
        "empty-uid",
        "no-uid",
        "uid-is-name",
        "uid-is-real-uid",
      ]);
    });

    it("returns the events of another Node only for that Node", () => {
      expect(eventNames(store.getEventsByObject(createNode("node-2", "node-2-real-uid")))).toEqual([
        "other-node-no-uid",
        "other-node-uid-is-name",
        "other-node-uid-is-real-uid",
      ]);
    });

    it("returns nothing for a Node without events", () => {
      expect(store.getEventsByObject(createNode("node-3", "node-3-real-uid"))).toEqual([]);
    });

    it("follows the events the store receives", () => {
      store.items.push(createEvent("later", { kind: "Node", name: "node-1", uid: "node-1-real-uid" }));

      expect(eventNames(store.getEventsByObject(node))).toEqual([
        "empty-uid",
        "later",
        "no-uid",
        "uid-is-name",
        "uid-is-real-uid",
      ]);
    });
  });

  it("matches the events of any other object by its UID", () => {
    const pod = new Pod({
      apiVersion: "v1",
      kind: "Pod",
      metadata: {
        name: "node-1",
        namespace: "default",
        resourceVersion: "1",
        uid: "pod-uid",
        selfLink: "/api/v1/namespaces/default/pods/node-1",
      },
    });

    store.items.replace([
      createEvent("pod-event", { kind: "Pod", name: "node-1", namespace: "default", uid: "pod-uid" }),
      createEvent("node-event", { kind: "Node", name: "node-1", uid: "node-1" }),
    ]);

    expect(eventNames(store.getEventsByObject(pod))).toEqual(["pod-event"]);
  });
});
