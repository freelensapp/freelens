/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeEvent, Pod } from "@freelensapp/kube-object";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import eventStoreInjectable from "../../../events/store.injectable";
import { renderFor } from "../../../test-utils/renderFor";
import { podsWarningColumnInjectable } from "../pods-warning-column.injectable";

import "@testing-library/jest-dom/vitest";

import type { DiRender } from "../../../test-utils/renderFor";

// The setup of the tests replaces withTooltip with a stub that renders the content inline; the formatters are what
// this test is about, so it renders the real tooltip.
vi.unmock("@freelensapp/tooltip");

const message =
  "0/8 nodes are available: 1 Insufficient memory, 2 node(s) had untolerated taint(s), " +
  "5 node(s) didn't match Pod's node affinity/selector. preemption: 0/8 nodes are available: " +
  "1 No preemption victims found for incoming pod, 7 Preemption is not helpful for scheduling.";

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
  spec: { containers: [] },
  status: { phase: "Pending", conditions: [], podIP: "", startTime: "" },
});

const warningEvent = new KubeEvent({
  apiVersion: "v1",
  kind: "Event",
  metadata: {
    name: "some-pod.failed-scheduling",
    namespace: "default",
    resourceVersion: "1",
    uid: "some-event-uid",
    selfLink: "/api/v1/namespaces/default/events/some-pod.failed-scheduling",
    creationTimestamp: "2026-12-14T12:00:00Z",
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
  type: "Warning",
  reason: "FailedScheduling",
  message,
});

describe("pods-warning-column", () => {
  let render: DiRender;
  let column: ReturnType<typeof podsWarningColumnInjectable.instantiate>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(eventStoreInjectable, () => ({ getEventsByObject: () => [warningEvent] }) as never);

    render = renderFor(di);
    column = di.inject(podsWarningColumnInjectable);
  });

  describe("when hovering the warning icon of a pod with a warning event", () => {
    let tooltip: HTMLElement;

    beforeEach(() => {
      const { container } = render(column.content(pod));
      const icon = container.querySelector(".Icon.warning");

      expect(icon).toBeInstanceOf(HTMLElement);

      act(() => {
        fireEvent.mouseEnter(icon as HTMLElement);
      });

      tooltip = screen.getByRole("tooltip");
    });

    it("shows the full message of the event", () => {
      expect(tooltip).toHaveTextContent(message);
    });

    it("wraps the message to the narrow width", () => {
      expect(tooltip).toHaveClass("formatter", "narrow");
    });

    it("does not keep the message on one line", () => {
      expect(tooltip).not.toHaveClass("nowrap");
    });
  });
});
