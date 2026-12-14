/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { maybeKubeApiInjectable } from "@freelensapp/kube-api-specifics";
import { KubeEvent } from "@freelensapp/kube-object";
import { fireEvent } from "@testing-library/react";
import { observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import navigateToEventsInjectable from "../../../../common/front-end-routing/routes/cluster/events/navigate-to-events.injectable";
import selectedNamespacesStorageInjectable from "../../../../features/namespace-filtering/renderer/storage.injectable";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../../kube-watch-api/subscribe-stores.injectable";
import siblingTabsInjectable from "../../../routes/sibling-tabs.injectable";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import { FilterType } from "../../item-object-list/page-filters/store";
import pageFiltersStoreInjectable from "../../item-object-list/page-filters/store.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { Events } from "../events";
import eventStoreInjectable from "../store.injectable";

import type { KubeEventData } from "@freelensapp/kube-object";

import type { DiContainer } from "@ogre-tools/injectable";
import type { RenderResult } from "@testing-library/react";
import type { ObservableMap } from "mobx";

import type { PageFiltersStore } from "../../item-object-list/page-filters/store";
import type { EventStore } from "../store";

function createEvent(name: string, overrides: Partial<KubeEventData>): KubeEvent {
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
    involvedObject: {
      apiVersion: "v1",
      kind: "Pod",
      name: "some-pod",
      namespace: "default",
      resourceVersion: "1",
      uid: "some-pod-uid",
      fieldPath: "",
    },
    ...overrides,
  });
}

// Created and last seen from the oldest to the newest, so that the default order, by Last Seen, is the reverse.
const events = [
  createEvent("pulled", {
    type: "Normal",
    reason: "Pulled",
    message: "Successfully pulled image",
    metadata: {
      name: "pulled",
      namespace: "default",
      resourceVersion: "1",
      uid: "pulled-uid",
      selfLink: "/api/v1/namespaces/default/events/pulled",
      creationTimestamp: "2026-11-24T10:00:00Z",
    },
    lastTimestamp: "2026-11-24T10:00:00Z",
  }),
  createEvent("back-off", {
    type: "Warning",
    reason: "BackOff",
    message: "Back-off restarting failed container",
    metadata: {
      name: "back-off",
      namespace: "default",
      resourceVersion: "1",
      uid: "back-off-uid",
      selfLink: "/api/v1/namespaces/default/events/back-off",
      creationTimestamp: "2026-11-24T10:01:00Z",
    },
    lastTimestamp: "2026-11-24T10:01:00Z",
  }),
  createEvent("without-reason", {
    type: "Normal",
    message: "An event without a reason",
    metadata: {
      name: "without-reason",
      namespace: "default",
      resourceVersion: "1",
      uid: "without-reason-uid",
      selfLink: "/api/v1/namespaces/default/events/without-reason",
      creationTimestamp: "2026-11-24T10:02:00Z",
    },
    lastTimestamp: "2026-11-24T10:02:00Z",
  }),
  createEvent("scheduled", {
    type: "Normal",
    reason: "Scheduled",
    message: "Successfully assigned default/some-pod to node-1",
    metadata: {
      name: "scheduled",
      namespace: "default",
      resourceVersion: "1",
      uid: "scheduled-uid",
      selfLink: "/api/v1/namespaces/default/events/scheduled",
      creationTimestamp: "2026-11-24T10:03:00Z",
    },
    lastTimestamp: "2026-11-24T10:03:00Z",
  }),
];

describe("<Events />", () => {
  let di: DiContainer;
  let result: RenderResult;
  let hiddenTableColumns: ObservableMap<string, Set<string>>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T11:00:00Z"));

    di = getDiForUnitTesting();

    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(selectedNamespacesStorageInjectable, () => ({ get: () => ({}) }) as any);
    di.override(maybeKubeApiInjectable, () => ({}));
    di.override(siblingTabsInjectable, () => ({ get: () => [] }) as any);
    di.override(subscribeStoresInjectable, () => () => () => {});
    di.override(navigateToEventsInjectable, () => () => {});
    // A user who has shown every column; the defaults apply only without a saved config.
    hiddenTableColumns = observable.map([["events", new Set<string>()]]);
    di.override(userPreferencesStateInjectable, () => ({ hiddenTableColumns }) as any);
    di.override(
      eventStoreInjectable,
      () =>
        ({
          api: { kind: "Event", isNamespaced: true },
          limit: 1000,
          isLoaded: true,
          contextItems: events,
          getByPath: () => undefined,
          getTotalCount: () => events.length,
          pickOnlySelected: (items: KubeEvent[]) => items,
          isSelectedAll: () => false,
          isSelected: () => false,
        }) as unknown as EventStore,
    );

    result = renderFor(di)(<Events compact />);
  });

  // The column ids of the head, in the order of the columns.
  const getHeadColumns = () =>
    [...result.baseElement.querySelectorAll(".TableHead .TableCell")].map((cell) => cell.getAttribute("id"));
  const getReasonHead = () => result.baseElement.querySelector(".TableHead .TableCell.reason") as HTMLElement;
  // The label of the cell, without the tooltip rendered next to it.
  const getReasons = () =>
    [...result.baseElement.querySelectorAll(".TableRow .TableCell.reason")].map(
      (cell) => cell.firstElementChild?.textContent,
    );

  it("shows the Reason column after Type", () => {
    const head = getHeadColumns();
    const type = head.indexOf("type");

    expect(head.slice(type, type + 3)).toEqual(["type", "reason", "message"]);
    expect(getReasonHead()).toHaveTextContent(/^Reason/);
  });

  it("shows Last Seen and no Age", () => {
    const head = getHeadColumns();

    expect(head).toContain("last-seen");
    expect(head).not.toContain("age");
  });

  describe("for a user without a saved config of the columns", () => {
    beforeEach(() => {
      result.unmount();
      runInAction(() => hiddenTableColumns.delete("events"));
      result = renderFor(di)(<Events compact />);
    });

    it("hides the Type column", () => {
      expect(getHeadColumns()).not.toContain("type");
      expect([...(hiddenTableColumns.get("events") ?? [])]).toEqual(["type"]);
    });

    it("shows the Reason column first", () => {
      expect(getHeadColumns()[0]).toBe("reason");
    });
  });

  it("shows the reason of a Warning event in red, and its message as any other", () => {
    const rows = [...result.baseElement.querySelectorAll(".TableRow")];
    const cellOf = (row: Element, column: string) => row.querySelector(`.TableCell.${column}`) as HTMLElement;
    const [scheduled, , backOff] = rows;

    expect(cellOf(backOff, "reason")).toHaveClass("warning");
    expect(cellOf(backOff, "message")).not.toHaveClass("warning");
    expect(cellOf(scheduled, "reason")).not.toHaveClass("warning");
    expect(cellOf(scheduled, "message")).not.toHaveClass("warning");
  });

  it("makes the Reason column sortable", () => {
    expect(getReasonHead()).toHaveClass("sorting");
  });

  it("shows the reason of every event, and nothing for an event without one", () => {
    expect(getReasons()).toEqual(["Scheduled", "", "BackOff", "Pulled"]);
  });

  describe("when the events are sorted by reason", () => {
    beforeEach(() => {
      fireEvent.click(getReasonHead());
    });

    it("shows them in the order of their reason, an event without one first", () => {
      expect(getReasons()).toEqual(["", "BackOff", "Pulled", "Scheduled"]);
    });

    describe("when sorted by reason again", () => {
      beforeEach(() => {
        fireEvent.click(getReasonHead());
      });

      it("shows them in the reverse order", () => {
        expect(getReasons()).toEqual(["Scheduled", "Pulled", "BackOff", ""]);
      });
    });
  });

  describe("when searching for a reason", () => {
    beforeEach(() => {
      const pageFiltersStore: PageFiltersStore = di.inject(pageFiltersStoreInjectable);

      runInAction(() => pageFiltersStore.addFilter({ type: FilterType.SEARCH, value: "backoff" }));
    });

    it("shows only the events with that reason", () => {
      expect(getReasons()).toEqual(["BackOff"]);
    });
  });

  describe("when searching for a text that only an undefined reason would match", () => {
    beforeEach(() => {
      const pageFiltersStore: PageFiltersStore = di.inject(pageFiltersStoreInjectable);

      runInAction(() => pageFiltersStore.addFilter({ type: FilterType.SEARCH, value: "undefined" }));
    });

    it("shows no event", () => {
      expect(getReasons()).toEqual([]);
    });
  });
});
