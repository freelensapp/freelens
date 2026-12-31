/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeEvent, Node, Pod } from "@freelensapp/kube-object";
import { noop } from "@freelensapp/utilities";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

describe("EventStore.getWarnings", () => {
  let store: EventStore;

  beforeEach(() => {
    store = new EventStore(dependencies, { objectConstructor: KubeEvent } as Partial<KubeEventApi> as KubeEventApi);
  });

  function createWarning(name: string, involvedObject: Partial<ObjectReference>, lastTimestamp: string): KubeEvent {
    const event = createEvent(name, involvedObject);

    event.type = "Warning";
    event.lastTimestamp = lastTimestamp;

    return event;
  }

  const warningNames = () =>
    store
      .getWarnings()
      .map((event) => event.getName())
      .sort();

  it("gives for each object the warning last seen, not the one created last", () => {
    const deployment = { kind: "Deployment", name: "app", namespace: "default", uid: "app-uid" };

    // The store keeps the event created last first.
    store.items.replace([
      createWarning("created-last", deployment, "2026-11-24T10:10:00Z"),
      createWarning("seen-last", deployment, "2026-11-24T10:30:00Z"),
    ]);

    expect(warningNames()).toEqual(["seen-last"]);
  });

  it("takes the warnings of one Node together, whatever their uid holds", () => {
    store.items.replace([
      createWarning("uid-is-name", { kind: "Node", name: "node-1", uid: "node-1" }, "2026-11-24T10:00:00Z"),
      createWarning("real-uid", { kind: "Node", name: "node-1", uid: "node-1-real-uid" }, "2026-11-24T10:20:00Z"),
      createWarning("no-uid", { kind: "Node", name: "node-1" }, "2026-11-24T10:10:00Z"),
    ]);

    expect(warningNames()).toEqual(["real-uid"]);
  });

  it("keeps apart the objects of warnings without a uid", () => {
    store.items.replace([
      createWarning("node-2", { kind: "Node", name: "node-2" }, "2026-11-24T10:00:00Z"),
      createWarning("node-3", { kind: "Node", name: "node-3" }, "2026-11-24T10:00:00Z"),
      createWarning("service", { kind: "Service", name: "svc", namespace: "default" }, "2026-11-24T10:00:00Z"),
    ]);

    expect(warningNames()).toEqual(["node-2", "node-3", "service"]);
  });

  describe("for a Pod", () => {
    const podReference = { kind: "Pod", name: "app", namespace: "other", uid: "app-pod-uid" };

    function createPod({ phase, priority }: { phase: "Running" | "Failed"; priority?: number }): Pod {
      return new Pod({
        apiVersion: "v1",
        kind: "Pod",
        metadata: {
          name: "app",
          namespace: "other",
          resourceVersion: "1",
          uid: "app-pod-uid",
          selfLink: "/api/v1/namespaces/other/pods/app",
        },
        spec: { priority },
        status: { phase },
      } as ConstructorParameters<typeof Pod>[0]);
    }

    function setUp(pod: Pod | undefined) {
      const getPodById = vi.fn((id: string) => (id === pod?.getId() ? pod : undefined));

      store = new EventStore({ ...dependencies, getPodById }, {
        objectConstructor: KubeEvent,
      } as Partial<KubeEventApi> as KubeEventApi);
      store.items.replace([createWarning("pod-warning", podReference, "2026-11-24T10:00:00Z")]);

      return getPodById;
    }

    it("keeps the warning when the pod is not loaded, as in a namespace that is not selected", () => {
      const getPodById = setUp(undefined);

      expect(warningNames()).toEqual(["pod-warning"]);
      expect(store.getWarningsCount()).toBe(1);
      expect(getPodById).toHaveBeenCalledWith("app-pod-uid");
    });

    it("drops the warning when the pod is loaded and has no issues", () => {
      setUp(createPod({ phase: "Running" }));

      expect(warningNames()).toEqual([]);
    });

    it("keeps the warning when the pod is loaded and has issues", () => {
      setUp(createPod({ phase: "Failed" }));

      expect(warningNames()).toEqual(["pod-warning"]);
    });

    it("keeps the warning of a pod without issues when its priority is high", () => {
      setUp(createPod({ phase: "Running", priority: 500000 }));

      expect(warningNames()).toEqual(["pod-warning"]);
    });
  });
});

describe("EventStore.loadAll", () => {
  it("lists every event, without a limit that would return only the first page", async () => {
    const events = Array.from({ length: 1500 }, (_, index) => createEvent(`event-${index}`, { kind: "Pod" }));
    const list = vi.fn().mockResolvedValue(events);
    const store = new EventStore(dependencies, {
      objectConstructor: KubeEvent,
      isNamespaced: true,
      list,
    } as Partial<KubeEventApi> as KubeEventApi);

    await store.loadAll({ namespaces: ["default"] });

    expect(store.limit).toBeUndefined();
    expect(list).toHaveBeenCalledWith(expect.anything(), {});
    expect(store.items).toHaveLength(1500);
  });
});
