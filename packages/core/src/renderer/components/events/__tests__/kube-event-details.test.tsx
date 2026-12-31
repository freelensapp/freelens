/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kubeEventApiInjectable } from "@freelensapp/kube-api-specifics";
import { KubeEvent, Node, Pod } from "@freelensapp/kube-object";
import { fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import showDetailsInjectable from "../../kube-detail-params/show-details.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { KubeEventDetails } from "../kube-event-details";
import eventStoreInjectable from "../store.injectable";

import type { KubeEventData } from "@freelensapp/kube-object";

import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";

import type { ShowDetails } from "../../kube-detail-params/show-details.injectable";
import type { DiRender } from "../../test-utils/renderFor";
import type { EventStore } from "../store";

const pod = new Pod({
  apiVersion: "v1",
  kind: "Pod",
  metadata: {
    name: "some-pod",
    namespace: "default",
    resourceVersion: "1",
    uid: "some-pod-uid",
    selfLink: "/api/v1/namespaces/default/pods/some-pod",
  },
});

function createEvent(name: string, overrides: Partial<KubeEventData> = {}): KubeEvent {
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

const longMessage = `Back-off pulling image "registry.example.com/some/image:latest": ${"x".repeat(300)}`;

const legacyWarning = createEvent("legacy-warning", {
  type: "Warning",
  reason: "BackOff",
  message: longMessage,
  count: 3,
  firstTimestamp: "2026-11-24T10:00:00Z",
  lastTimestamp: "2026-11-24T10:05:00Z",
  source: { component: "kubelet", host: "node-1" },
  involvedObject: {
    apiVersion: "v1",
    kind: "Pod",
    name: "some-pod",
    namespace: "default",
    resourceVersion: "1",
    uid: "some-pod-uid",
    fieldPath: "spec.containers{app}",
  },
});

const newOnce = createEvent("new-once", {
  type: "Normal",
  reason: "Scaled",
  message: "Scaled once",
  eventTime: "2026-11-24T10:10:00.123456Z",
  reportingComponent: "keda-operator",
});

const newRepeated = createEvent("new-repeated", {
  type: "Normal",
  reason: "Scaled",
  message: "Scaled again",
  eventTime: "2026-11-24T10:01:00.000000Z",
  series: { count: 4, lastObservedTime: "2026-11-24T10:20:00.000000Z" },
  reportingComponent: "keda-operator",
});

describe("<KubeEventDetails />", () => {
  let render: DiRender;
  let events: KubeEvent[];
  let showDetails: Mock<ShowDetails>;
  let list: Mock;
  let result: RenderResult;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T11:00:00Z"));

    const di = getDiForUnitTesting();

    events = [];
    showDetails = vi.fn<ShowDetails>();
    list = vi.fn().mockResolvedValue([]);

    di.override(
      eventStoreInjectable,
      () =>
        ({
          getEventsByObject: () => events,
        }) as Partial<EventStore> as EventStore,
    );
    di.override(showDetailsInjectable, () => showDetails);
    di.override(kubeEventApiInjectable, () => ({ list }) as never);

    render = renderFor(di);
  });

  const getRows = () => [...result.baseElement.querySelectorAll(".TableRow")] as HTMLElement[];
  const getCells = (row: HTMLElement) => [...row.querySelectorAll(".TableCell")] as HTMLElement[];

  describe("given an object without events", () => {
    beforeEach(() => {
      result = render(<KubeEventDetails object={pod} />);
    });

    it("shows that no events were found", () => {
      expect(result.getByText("No events found")).toBeInTheDocument();
    });

    it("shows no table", () => {
      expect(result.baseElement.querySelector(".Table")).toBeNull();
    });
  });

  describe("given an object with more events than a details table shows at once", () => {
    beforeEach(() => {
      events = Array.from({ length: 25 }, (_, index) =>
        createEvent(`event-${index}`, {
          message: `Event ${index}`,
          lastTimestamp: new Date(Date.parse("2026-11-24T10:00:00Z") + index * 60_000).toISOString(),
        }),
      );
      result = render(<KubeEventDetails object={pod} />);
    });

    it("shows them in a virtual table, newest first", () => {
      expect(result.baseElement.querySelector(".Table")).toHaveClass("virtual");
      expect(getRows()[0].dataset.testid).toBe("kube-event-details-row-event-24-uid");
    });
  });

  describe("given an object with legacy and events.k8s.io/v1 events", () => {
    beforeEach(() => {
      events = [legacyWarning, newOnce, newRepeated];
      result = render(<KubeEventDetails object={pod} />);
    });

    it("shows the columns Reason, Message, Source, Count and Last Seen", () => {
      const head = result.baseElement.querySelector(".TableHead") as HTMLElement;

      // A text title is the badge of its tooltip; the mock of the tooltip repeats it.
      expect(getCells(head).map((cell) => (cell.querySelector(".badge") ?? cell).textContent)).toEqual([
        "Reason",
        "Message",
        "Source",
        "Count",
        "Last Seen",
      ]);
    });

    it("shows one row per event, newest first", () => {
      expect(getRows().map((row) => row.dataset.testid)).toEqual([
        "kube-event-details-row-new-repeated-uid",
        "kube-event-details-row-new-once-uid",
        "kube-event-details-row-legacy-warning-uid",
      ]);
    });

    it("shows the reason, the message, the source, the count and the time since the event was last seen", () => {
      expect(
        ["new-repeated-uid", "new-once-uid", "legacy-warning-uid"].map((id) =>
          ["reason", "message", "source", "count", "last-seen"].map(
            (column) => result.getByTestId(`kube-event-details-${column}-${id}`).textContent,
          ),
        ),
      ).toEqual([
        ["Scaled", "Scaled again", "keda-operator", "4", "40m"],
        ["Scaled", "Scaled once", "keda-operator", "1", "49m"],
        ["BackOff", longMessage, "kubelet node-1", "3", "55m"],
      ]);
    });

    it("shows the reason of a Warning event in red, and its message as any other", () => {
      const [newest, , warning] = getRows();
      const [warningReason, warningMessage] = getCells(warning);
      const [newestReason, newestMessage] = getCells(newest);

      expect(warningReason.className).toMatch(/warning/);
      expect(warningMessage.className).not.toMatch(/warning/);
      expect(newestReason.className).not.toMatch(/warning/);
      expect(newestMessage.className).not.toMatch(/warning/);
    });

    it("shows the full reason in the tooltip of the reason", () => {
      expect(result.getByTestId("tooltip-content-for-kube-event-details-reason-legacy-warning-uid").textContent).toBe(
        "BackOff",
      );
    });

    it("shows the full message and the sub-object in the tooltip of the message", () => {
      const tooltip = result.getByTestId("tooltip-content-for-kube-event-details-message-legacy-warning-uid");

      expect(tooltip).toHaveTextContent(longMessage);
      expect(tooltip).toHaveTextContent("Sub-object: spec.containers{app}");
    });

    it("shows the message alone in the tooltip of an event without a sub-object", () => {
      expect(result.getByTestId("tooltip-content-for-kube-event-details-message-new-once-uid").textContent).toBe(
        "Scaled once",
      );
    });

    it("shows when the event was last seen in the tooltip of Last Seen", () => {
      expect(result.getByTestId("tooltip-content-for-kube-event-details-last-seen-new-repeated-uid").textContent).toBe(
        "2026-11-24T10:20:00Z",
      );
    });

    describe("when a row is clicked", () => {
      beforeEach(() => {
        const [, , warning] = getRows();

        fireEvent.click(warning);
      });

      it("opens the details of the event", () => {
        expect(showDetails).toHaveBeenCalledWith("/api/v1/namespaces/default/events/legacy-warning", false);
      });
    });
  });
  describe("listing the object's own events", () => {
    it("shows the events that the store leaves out", async () => {
      list.mockResolvedValue([
        createEvent("oom", { type: "Warning", reason: "OOMKilling", message: "Memory cgroup out of memory" }),
      ]);

      result = render(<KubeEventDetails object={pod} />);

      await vi.waitFor(() => expect(result.getByTestId("kube-event-details-row-oom-uid")).toBeInTheDocument());
      expect(result.getByTestId("kube-event-details-reason-oom-uid")).toHaveTextContent("OOMKilling");
      expect(list).toHaveBeenCalledWith({ namespace: "default" }, { fieldSelector: "involvedObject.uid=some-pod-uid" });
    });

    it("shows an event once when both the store and the listing have it", async () => {
      events = [createEvent("backoff", { message: "Back-off restarting" })];
      list.mockResolvedValue([createEvent("backoff", { message: "Back-off restarting" })]);

      result = render(<KubeEventDetails object={pod} />);

      await vi.waitFor(() => expect(list).toHaveBeenCalled());
      await Promise.resolve();
      expect(getRows()).toHaveLength(1);
    });

    it("prefers the store's copy of an event, which its watch keeps current", async () => {
      events = [createEvent("backoff", { message: "Back-off restarting", count: 5 })];
      list.mockResolvedValue([createEvent("backoff", { message: "Back-off restarting", count: 2 })]);

      result = render(<KubeEventDetails object={pod} />);

      await vi.waitFor(() => expect(list).toHaveBeenCalled());
      await Promise.resolve();
      expect(result.getByTestId("kube-event-details-count-backoff-uid")).toHaveTextContent("5");
    });

    it("leaves out listed events about another object", async () => {
      list.mockResolvedValue([
        createEvent("other", {
          involvedObject: {
            apiVersion: "v1",
            kind: "Pod",
            name: "other-pod",
            namespace: "default",
            resourceVersion: "1",
            uid: "other-pod-uid",
            fieldPath: "",
          },
        }),
      ]);

      result = render(<KubeEventDetails object={pod} />);

      await vi.waitFor(() => expect(list).toHaveBeenCalled());
      await Promise.resolve();
      expect(result.getByText("No events found")).toBeInTheDocument();
    });

    it("lists the events of a node by its kind and name, as their uid is not reliable", async () => {
      const node = new Node({
        apiVersion: "v1",
        kind: "Node",
        metadata: { name: "node-1", resourceVersion: "1", selfLink: "/api/v1/nodes/node-1", uid: "node-uid" },
      });

      result = render(<KubeEventDetails object={node} />);

      await vi.waitFor(() =>
        expect(list).toHaveBeenCalledWith(
          { namespace: "" },
          { fieldSelector: "involvedObject.kind=Node,involvedObject.name=node-1" },
        ),
      );
    });

    describe("when the object changes", () => {
      const podAt = (resourceVersion: string, uid = "some-pod-uid") =>
        new Pod({
          apiVersion: "v1",
          kind: "Pod",
          metadata: {
            name: "some-pod",
            namespace: "default",
            resourceVersion,
            uid,
            selfLink: "/api/v1/namespaces/default/pods/some-pod",
          },
        });

      it("lists the events again at once after ten seconds", () => {
        const { rerender } = render(<KubeEventDetails object={podAt("1")} />);

        vi.advanceTimersByTime(10_000);
        rerender(<KubeEventDetails object={podAt("2")} />);

        expect(list).toHaveBeenCalledTimes(2);
      });

      it("lists a change within ten seconds at their end, once", () => {
        const { rerender } = render(<KubeEventDetails object={podAt("1")} />);

        rerender(<KubeEventDetails object={podAt("2")} />);
        rerender(<KubeEventDetails object={podAt("3")} />);
        vi.advanceTimersByTime(9_999);
        expect(list).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(1);
        expect(list).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(10_000);
        expect(list).toHaveBeenCalledTimes(2);
      });

      it("does not list a pending change once the details are closed", () => {
        const { rerender, unmount } = render(<KubeEventDetails object={podAt("1")} />);

        rerender(<KubeEventDetails object={podAt("2")} />);
        unmount();
        vi.advanceTimersByTime(10_000);

        expect(list).toHaveBeenCalledTimes(1);
      });

      it("lists the events of another object at once", () => {
        const { rerender } = render(<KubeEventDetails object={podAt("1")} />);

        rerender(<KubeEventDetails object={podAt("1", "other-uid")} />);

        expect(list).toHaveBeenCalledTimes(2);
      });
    });
  });
});
