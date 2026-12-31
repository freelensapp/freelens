/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeEvent, Node } from "@freelensapp/kube-object";
import { act } from "@testing-library/react";
import { computed, observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import activeThemeInjectable from "../../themes/active.injectable";
import eventStoreInjectable from "../events/store.injectable";
import kubeSelectedUrlParamInjectable from "../kube-detail-params/kube-selected-url.injectable";
import toggleKubeDetailsPaneInjectable from "../kube-detail-params/toggle-details.injectable";
import namespaceStoreInjectable from "../namespaces/store.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import { renderFor } from "../test-utils/renderFor";
import { ClusterIssues } from "./cluster-issues";

import type { KubeEventData } from "@freelensapp/kube-object";

import type { DiContainer } from "@ogre-tools/injectable";
import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { EventStore } from "../events/store";
import type { NamespaceStore } from "../namespaces/store";
import type { NodeStore } from "../nodes/store";

function createWarning(name: string, overrides: Partial<KubeEventData>): KubeEvent {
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
    type: "Warning",
    involvedObject: {
      apiVersion: "v1",
      kind: "Pod",
      name: "app-1",
      namespace: "default",
      resourceVersion: "1",
      uid: "app-1-uid",
      fieldPath: "",
    },
    ...overrides,
  });
}

const pressuredNode = new Node({
  apiVersion: "v1",
  kind: "Node",
  metadata: { name: "node-1", resourceVersion: "1", uid: "node-1-uid", selfLink: "/api/v1/nodes/node-1" },
  spec: {},
  status: {
    conditions: [
      {
        type: "MemoryPressure",
        status: "True",
        reason: "KubeletHasInsufficientMemory",
        message: "kubelet has insufficient memory available",
        lastTransitionTime: "2026-11-24T10:20:00Z",
      },
    ],
  },
});

const backOff = createWarning("back-off", {
  reason: "BackOff",
  message: "Back-off restarting failed container",
  count: 5,
  lastTimestamp: "2026-11-24T10:50:00Z",
});

const failedScheduling = createWarning("failed-scheduling", {
  reason: "FailedScheduling",
  message: "0/3 nodes are available",
  eventTime: "2026-11-24T10:01:00.000000Z",
  series: { count: 3, lastObservedTime: "2026-11-24T10:40:00.000000Z" },
  involvedObject: {
    apiVersion: "v1",
    kind: "Pod",
    name: "app-2",
    namespace: "default",
    resourceVersion: "1",
    uid: "app-2-uid",
    fieldPath: "",
  },
});

describe("<ClusterIssues />", () => {
  let di: DiContainer;
  let result: RenderResult;
  let nodes: Node[];
  let warnings: KubeEvent[];
  let getWarnings: Mock<() => KubeEvent[]>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T11:00:00Z"));

    di = getDiForUnitTesting();
    nodes = [];
    warnings = observable.array([], { deep: false });
    // Reads the warnings as the store does, so that the panel follows them.
    getWarnings = vi.fn(() => warnings.slice());

    di.override(activeThemeInjectable, () => computed(() => ({ type: "dark" })) as any);
    di.override(nodeStoreInjectable, () => ({ items: nodes }) as Partial<NodeStore> as NodeStore);
    di.override(
      eventStoreInjectable,
      () =>
        ({
          isLoaded: true,
          loadAll: async () => [],
          getWarnings,
        }) as Partial<EventStore> as EventStore,
    );
    di.override(
      namespaceStoreInjectable,
      () => ({ items: [] as unknown[], loadAll: async () => [] }) as unknown as NamespaceStore,
    );
    di.override(
      apiManagerInjectable,
      () =>
        ({
          lookupApiLink: ({ kind, name }: { kind: string; name: string }) =>
            `/api/v1/namespaces/default/${kind.toLowerCase()}s/${name}`,
        }) as Partial<ApiManager> as ApiManager,
    );
    di.override(kubeSelectedUrlParamInjectable, () => ({ get: () => "" }) as any);
    di.override(toggleKubeDetailsPaneInjectable, () => vi.fn());
  });

  const render = () => {
    result = renderFor(di)(<ClusterIssues />);
  };

  // The label of a cell, without the tooltip rendered next to it.
  const labelOf = (cell: Element) => (cell.firstElementChild ?? cell).textContent;
  // A text title is the badge of its tooltip; the mock of the tooltip repeats it.
  const getHead = () =>
    [...result.baseElement.querySelectorAll(".TableHead .TableCell")].map(
      (cell) => cell.querySelector(".badge")?.textContent ?? labelOf(cell),
    );
  const getRows = () =>
    [...result.baseElement.querySelectorAll(".TableRow")].map((row) =>
      [...row.querySelectorAll(".TableCell")].map(labelOf),
    );

  describe("given warning events and a node under pressure", () => {
    beforeEach(() => {
      nodes.push(pressuredNode);
      warnings.push(failedScheduling, backOff);
      render();
    });

    it("shows the columns Reason, Message, Involved Object, Count and Last Seen", () => {
      expect(getHead()).toEqual(["Reason", "Message", "Involved Object", "Count", "Last Seen"]);
    });

    it("shows the warnings last seen first, with the kind of their object", () => {
      expect(getRows()).toEqual([
        ["BackOff", "Back-off restarting failed container", "Pod: app-1", "5", "10m"],
        ["FailedScheduling", "0/3 nodes are available", "Pod: app-2", "3", "20m"],
        ["KubeletHasInsufficientMemory", "kubelet has insufficient memory available", "Node: node-1", "", "40m"],
      ]);
    });

    it("marks the reason of every warning", () => {
      const reasons = [...result.baseElement.querySelectorAll(".TableRow .TableCell")].filter((cell) =>
        cell.className.includes("reason"),
      );

      expect(reasons).toHaveLength(3);
    });

    it("goes through the events once for all the rows", () => {
      expect(getRows()).toHaveLength(3);
      expect(getWarnings).toHaveBeenCalledTimes(1);
    });

    it("follows the events, going through them once per change", () => {
      getWarnings.mockClear();

      act(() => runInAction(() => warnings.splice(0, 1)));

      expect(getRows().map(([reason]) => reason)).toEqual(["BackOff", "KubeletHasInsufficientMemory"]);
      expect(getWarnings).toHaveBeenCalledTimes(1);
    });
  });

  describe("given no warnings", () => {
    beforeEach(() => {
      render();
    });

    it("shows that everything is fine at the top of the panel", () => {
      const noIssues = result.getByText("No issues found").parentElement as HTMLElement;

      expect(noIssues).toHaveClass("justify-start");
      expect(noIssues).not.toHaveClass("justify-center");
    });
  });
});
