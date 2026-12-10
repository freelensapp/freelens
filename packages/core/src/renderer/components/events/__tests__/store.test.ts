/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeEvent, Node, Pod } from "@freelensapp/kube-object";
import { noop } from "@freelensapp/utilities";
import { describe, expect, it } from "vitest";
import { EventStore } from "../store";

import type { EventStoreDependencies } from "../store";

const dependencies = {
  getPodById: () => undefined,
  watchReconnect: { subscribe: () => noop },
  context: {
    allNamespaces: ["default"],
    contextNamespaces: ["default"],
    hasSelectedAll: true,
    isGlobalWatchEnabled: () => true,
    isLoadingAll: () => true,
  },
  logger: { debug: noop, error: noop, info: noop, silly: noop, warn: noop },
} as unknown as EventStoreDependencies;

const eventAbout = (name: string, involvedObject: { kind: string; name: string; uid: string }) =>
  new KubeEvent({
    apiVersion: "v1",
    kind: "Event",
    metadata: {
      name,
      namespace: "default",
      resourceVersion: "1",
      selfLink: `/api/v1/namespaces/default/events/${name}`,
      uid: `${name}-uid`,
    },
    involvedObject: { apiVersion: "v1", namespace: "", fieldPath: "", resourceVersion: "", ...involvedObject },
  });

describe("EventStore.getEventsByObject", () => {
  const node = new Node({
    apiVersion: "v1",
    kind: "Node",
    metadata: { name: "node-1", resourceVersion: "1", selfLink: "/api/v1/nodes/node-1", uid: "node-uid" },
  });
  const storeWith = (...events: KubeEvent[]) => {
    const store = new EventStore(dependencies, { objectConstructor: KubeEvent } as never);

    store.items.replace(events);

    return store;
  };

  it("finds the events of a node whatever uid they give it", () => {
    const store = storeWith(
      eventAbout("by-name", { kind: "Node", name: "node-1", uid: "node-1" }),
      eventAbout("by-uid", { kind: "Node", name: "node-1", uid: "node-uid" }),
      eventAbout("no-uid", { kind: "Node", name: "node-1", uid: "" }),
      eventAbout("other-node", { kind: "Node", name: "node-2", uid: "node-2" }),
      eventAbout("pod-named-like-the-node", { kind: "Pod", name: "node-1", uid: "node-1" }),
    );

    expect(store.getEventsByObject(node).map((event) => event.getName())).toEqual(["by-name", "by-uid", "no-uid"]);
  });

  it("finds the events of another object by its uid", () => {
    const pod = new Pod({
      apiVersion: "v1",
      kind: "Pod",
      metadata: {
        name: "app",
        namespace: "default",
        resourceVersion: "1",
        selfLink: "/api/v1/namespaces/default/pods/app",
        uid: "pod-uid",
      },
    });
    const store = storeWith(
      eventAbout("own", { kind: "Pod", name: "app", uid: "pod-uid" }),
      eventAbout("earlier-pod", { kind: "Pod", name: "app", uid: "earlier-uid" }),
    );

    expect(store.getEventsByObject(pod).map((event) => event.getName())).toEqual(["own"]);
  });
});
