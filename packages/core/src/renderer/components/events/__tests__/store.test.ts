/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeEvent } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import directoryForKubeConfigsInjectable from "../../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../common/cluster/cluster";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import eventStoreInjectable from "../store.injectable";

import type { KubeEventData } from "@freelensapp/kube-object";

import type { EventStore } from "../store";

const eventData = (uid: string, creationTimestamp: string): KubeEventData => ({
  apiVersion: "v1",
  kind: "Event",
  metadata: {
    name: uid,
    namespace: "default",
    uid,
    resourceVersion: "1",
    creationTimestamp,
    selfLink: `/api/v1/namespaces/default/events/${uid}`,
  },
  involvedObject: {
    apiVersion: "v1",
    kind: "Pod",
    name: "some-pod",
    namespace: "default",
    uid: "some-pod-uid",
    fieldPath: "",
    resourceVersion: "1",
  },
});

describe("EventStore", () => {
  let eventStore: EventStore;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );

    eventStore = di.inject(eventStoreInjectable);
  });

  it("keeps at most the 50,000 newest events when a watch event arrives", () => {
    const older = Array.from(
      { length: 50_000 },
      (_, index) => new KubeEvent(eventData(`event-${index}`, "2026-01-01T00:00:00Z")),
    );

    eventStore.items.replace(older);
    eventStore["eventsBuffer"].push({ type: "ADDED", object: eventData("newest", "2026-01-02T00:00:00Z") });
    eventStore["updateFromEventsBuffer"]();

    expect(eventStore.items).toHaveLength(50_000);
    expect(eventStore.items[0].getId()).toBe("newest");
  });
});
