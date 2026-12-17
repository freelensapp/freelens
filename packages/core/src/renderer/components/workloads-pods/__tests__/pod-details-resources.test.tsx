/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod } from "@freelensapp/kube-object";
import { describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { PodDetails } from "../pod-details";

import type { PodSpec, PodStatus } from "@freelensapp/kube-object";

vi.mock("../details/containers/pod-details-containers", () => ({ PodDetailsContainers: () => null }));
vi.mock("../details/containers/pod-details-init-containers", () => ({ PodDetailsInitContainers: () => null }));
vi.mock("../details/containers/pod-details-ephemeral-containers", () => ({
  PodDetailsEphemeralContainers: () => null,
}));
vi.mock("../details/volumes/view", () => ({ PodVolumes: () => null }));
vi.mock("../../kube-object-link", () => ({
  LinkToNode: () => null,
  LinkToPriorityClass: () => null,
  LinkToRuntimeClass: () => null,
  LinkToServiceAccount: () => null,
}));

const resources = {
  requests: { cpu: "100m", memory: "64Mi" },
  limits: { cpu: "200m", memory: "128Mi" },
};

const runningStatus: PodStatus = {
  phase: "Running",
  conditions: [],
  podIP: "10.244.0.9",
  startTime: "2026-12-17T00:00:00Z",
};

function renderPod(spec: Partial<PodSpec>, status: Partial<PodStatus> = {}) {
  const render = renderFor(getDiForUnitTesting());
  const pod = new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name: "test-pod",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/api/v1/namespaces/default/pods/test-pod",
      uid: "pod-uid",
    },
    spec: { containers: [{ name: "main" }], ...spec },
    status: { ...runningStatus, ...status },
  });

  return render(<PodDetails object={pod} />);
}

const itemNames = (container: HTMLElement) =>
  [...container.querySelectorAll(".DrawerItem > .name")]
    .map((element) => element.textContent)
    .filter((name) => /Requests|Limits|Resize/.test(name ?? ""));

const itemValue = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll(".DrawerItem")]
    .find((item) => item.querySelector(":scope > .name")?.textContent === name)
    ?.querySelector(":scope > .value")?.textContent;

describe("<PodDetails /> resources", () => {
  it("shows only the pod-level resources of the spec when the status matches them", () => {
    const { container } = renderPod({ resources }, { resources, allocatedResources: { cpu: "100m", memory: "64Mi" } });

    expect(itemNames(container)).toStrictEqual(["Requests", "Limits"]);
    expect(itemValue(container, "Requests")).toBe("cpu=100mmemory=64Mi");
    expect(itemValue(container, "Limits")).toBe("cpu=200mmemory=128Mi");
  });

  it("counts the overhead in the resources the node allocated", () => {
    const { container } = renderPod(
      { resources, overhead: { cpu: "250m", memory: "120Mi" } },
      { resources, allocatedResources: { cpu: "350m", memory: "184Mi" } },
    );

    expect(itemNames(container)).toStrictEqual(["Requests", "Limits"]);
  });

  it("shows only the spec when the status has no resources, as older clusters report it", () => {
    const { container } = renderPod({ resources });

    expect(itemNames(container)).toStrictEqual(["Requests", "Limits"]);
  });

  it("shows nothing for a Pod without pod-level resources, whatever the status adds up to", () => {
    const { container } = renderPod(
      {},
      {
        resources: { requests: { cpu: "79m", memory: "64Mi" }, limits: { cpu: "200m", memory: "128Mi" } },
        allocatedResources: { cpu: "100m", memory: "64Mi" },
      },
    );

    expect(itemNames(container)).toStrictEqual([]);
  });

  it("shows the allocated and applied resources and the reason of a deferred resize", () => {
    const { container } = renderPod(
      { resources: { requests: { cpu: "3500m", memory: "64Mi" }, limits: { cpu: "3500m", memory: "128Mi" } } },
      {
        resources,
        allocatedResources: { cpu: "100m", memory: "64Mi" },
        conditions: [
          {
            type: "PodResizePending",
            status: "True",
            reason: "Deferred",
            message: "Node didn't have enough resource: cpu, requested: 3500, used: 1550, capacity: 4000",
          },
        ],
      },
    );

    expect(itemNames(container)).toStrictEqual([
      "Requests",
      "Allocated Requests",
      "Applied Requests",
      "Limits",
      "Applied Limits",
      "Resize",
    ]);
    expect(itemValue(container, "Allocated Requests")).toBe("cpu=100mmemory=64Mi");
    expect(itemValue(container, "Applied Requests")).toBe("cpu=100mmemory=64Mi");
    expect(itemValue(container, "Applied Limits")).toBe("cpu=200mmemory=128Mi");
    expect(itemValue(container, "Resize")).toBe(
      "Pending (Deferred): Node didn't have enough resource: cpu, requested: 3500, used: 1550, capacity: 4000",
    );
  });

  it("shows the reason of a resize of the containers that failed", () => {
    const { container } = renderPod(
      {},
      {
        conditions: [
          {
            type: "PodResizeInProgress",
            status: "True",
            reason: "Error",
            message: "cannot decrease memory limits",
          },
        ],
      },
    );

    expect(itemNames(container)).toStrictEqual(["Resize"]);
    expect(itemValue(container, "Resize")).toBe("In Progress (Error): cannot decrease memory limits");
  });

  it("shows a resize in progress without a reason", () => {
    const { container } = renderPod({}, { conditions: [{ type: "PodResizeInProgress", status: "True" }] });

    expect(itemValue(container, "Resize")).toBe("In Progress");
  });

  it("hides the resize of resize conditions that are not true", () => {
    const { container } = renderPod({}, { conditions: [{ type: "PodResizePending", status: "False" }] });

    expect(itemNames(container)).toStrictEqual([]);
  });
});
