/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod } from "@freelensapp/kube-object";
import autoBind from "auto-bind";
import { compact, groupBy } from "es-toolkit";
import { computed } from "mobx";
import { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import { getEventLastSeenTime } from "./event-occurrence";

import type { KubeEventApi } from "@freelensapp/kube-api";
import type { KubeEvent, KubeObject } from "@freelensapp/kube-object";

import type { ItemSorting } from "../../../common/item.store";
import type { KubeObjectStoreDependencies, KubeObjectStoreOptions } from "../../../common/k8s-api/kube-object.store";
import type { GetPodById } from "../workloads-pods/get-pod-by-id.injectable";

export interface EventStoreDependencies extends KubeObjectStoreDependencies {
  getPodById: GetPodById;
}

export class EventStore extends KubeObjectStore<KubeEvent, KubeEventApi> {
  constructor(
    protected readonly dependencies: EventStoreDependencies,
    api: KubeEventApi,
    opts: KubeObjectStoreOptions = {},
  ) {
    super(dependencies, api, opts);
    autoBind(this);
  }

  protected bindWatchEventsUpdater() {
    return super.bindWatchEventsUpdater(5000);
  }

  protected readonly sorting: ItemSorting<KubeEvent> = {
    by: [
      (event) => -event.getCreationTimestamp(), // keep events order as timeline ("fresh" on top)
    ],
    order: "asc",
  };

  @computed get eventsByObjectId(): Map<string, KubeEvent[]> {
    return groupEvents(this.items, (evt) => evt.involvedObject.uid);
  }

  @computed protected get eventsByNodeName(): Map<string, KubeEvent[]> {
    return groupEvents(
      this.items.filter((evt) => evt.involvedObject.kind === "Node"),
      (evt) => evt.involvedObject.name,
    );
  }

  getEventsByObject(obj: KubeObject): KubeEvent[] {
    if (obj.kind === "Node") {
      // The involvedObject.uid of a Node event is not reliable: depending on the component
      // that reported it, it holds the node's name, the node's real UID or nothing at all.
      // The name of a Node is unique in the cluster, so its events are matched by name.
      return this.eventsByNodeName.get(obj.getName()) ?? [];
    }

    return this.eventsByObjectId.get(obj.getId()) ?? [];
  }

  /**
   * The Warning event last seen for each object, leaving out the pods without issues.
   */
  private warningsCache: { items: KubeEvent[]; length: number; result: KubeEvent[] } | undefined;

  getWarnings() {
    // Memoized on the items reference and length: the cluster page calls this on every
    // render, and with hundreds of thousands of events the regrouping dominated the CPU.
    if (
      this.warningsCache &&
      this.warningsCache.items === this.items &&
      this.warningsCache.length === this.items.length
    ) {
      return this.warningsCache.result;
    }

    const warnings = this.items.filter((event) => event.type == "Warning");
    const groupsByInvolvedObject = groupBy(warnings, getInvolvedObjectKey);
    const eventsWithError = Object.values(groupsByInvolvedObject).map((events) => {
      const recent = events.reduce((latest, event) =>
        getEventLastSeenTime(event) > getEventLastSeenTime(latest) ? event : latest,
      );
      const { kind, uid } = recent.involvedObject;

      if (kind == Pod.kind) {
        // Wipe out running pods
        const pod = this.dependencies.getPodById(uid);

        if (!pod || (!pod.hasIssues() && (pod.spec?.priority ?? 0) < 500000)) {
          return undefined;
        }
      }

      return recent;
    });

    const result = compact(eventsWithError);

    this.warningsCache = { items: this.items, length: this.items.length, result };

    return result;
  }

  getWarningsCount() {
    return this.getWarnings().length;
  }
}

/**
 * What identifies the object of an event. A Node goes by its name, as the uid of its events is not reliable (see
 * getEventsByObject), and an object of an event without a uid by its kind, namespace and name.
 */
export function getInvolvedObjectKey(event: KubeEvent): string {
  const { kind, namespace = "", name, uid } = event.involvedObject;

  if (kind === "Node") {
    return `Node/${name}`;
  }

  return uid || `${kind}/${namespace}/${name}`;
}

function groupEvents(events: KubeEvent[], getKey: (event: KubeEvent) => string): Map<string, KubeEvent[]> {
  const map = new Map<string, KubeEvent[]>();

  for (const event of events) {
    const key = getKey(event);
    const bucket = map.get(key);

    if (bucket) {
      bucket.push(event);
    } else {
      map.set(key, [event]);
    }
  }

  return map;
}
