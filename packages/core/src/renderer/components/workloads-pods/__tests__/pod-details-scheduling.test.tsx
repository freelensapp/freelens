/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Deployment, Pod } from "@freelensapp/kube-object";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { getPodStatusMessage } from "../get-pod-status-message";
import { PodDetails } from "../pod-details";
import { PodDetailsTopologySpreadConstraints } from "../pod-details-topology-spread-constraints";

import type { KubeObjectMetadata, PodSpec, PodStatus, TopologySpreadConstraint } from "@freelensapp/kube-object";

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

const constraints: TopologySpreadConstraint[] = [
  {
    maxSkew: 1,
    topologyKey: "topology.kubernetes.io/zone",
    whenUnsatisfiable: "DoNotSchedule",
    labelSelector: {
      matchLabels: { app: "web" },
      matchExpressions: [{ key: "tier", operator: "In", values: ["frontend", "edge"] }],
    },
    minDomains: 3,
    nodeAffinityPolicy: "Ignore",
    nodeTaintsPolicy: "Honor",
    matchLabelKeys: ["pod-template-hash"],
  },
  {
    maxSkew: 2,
    topologyKey: "kubernetes.io/hostname",
    whenUnsatisfiable: "ScheduleAnyway",
  },
];

const pendingStatus: PodStatus = {
  phase: "Pending",
  conditions: [],
  podIP: "",
  startTime: "",
};

const gatedStatus: PodStatus = {
  ...pendingStatus,
  conditions: [
    {
      type: "PodScheduled",
      status: "False",
      reason: "SchedulingGated",
      message: "Scheduling is blocked due to non-empty scheduling gates",
    },
  ],
};

function createPod(
  spec: Partial<PodSpec>,
  status: PodStatus = pendingStatus,
  metadata: Partial<KubeObjectMetadata> = {},
) {
  return new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name: "test-pod",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/api/v1/namespaces/default/pods/test-pod",
      uid: "pod-uid",
      ...metadata,
    },
    spec: { containers: [{ name: "main" }], ...spec },
    status,
  });
}

function createDeployment(spec: Partial<PodSpec>) {
  return new Deployment({
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: "web",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/apps/v1/namespaces/default/deployments/web",
      uid: "deployment-uid",
    },
    spec: {
      replicas: 2,
      selector: { matchLabels: { app: "web" } },
      template: { metadata: { labels: { app: "web" } }, spec: { containers: [{ name: "main" }], ...spec } },
      strategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: 1, maxSurge: 1 } },
    },
  });
}

function getItem(container: HTMLElement, name: string) {
  const item = within(container)
    .getAllByText(name)
    .map((element) => element.closest(".DrawerItem"))
    .find((element): element is HTMLElement => element instanceof HTMLElement);

  if (!item) {
    throw new Error(`No drawer item named ${name}`);
  }

  return item.querySelector(":scope > .value") as HTMLElement;
}

function expectConstraints() {
  const rendered = screen.getAllByTestId("topology-spread-constraint");

  expect(rendered).toHaveLength(2);

  const [full, minimal] = rendered;

  expect(getItem(full, "Topology Key")).toHaveTextContent("topology.kubernetes.io/zone");
  expect(getItem(full, "Max Skew")).toHaveTextContent("1");
  expect(getItem(full, "When Unsatisfiable")).toHaveTextContent("DoNotSchedule");
  expect(getItem(full, "Label Selector")).toHaveTextContent("app=web");
  expect(getItem(full, "Label Selector")).toHaveTextContent("tier in (frontend, edge)");
  expect(getItem(full, "Min Domains")).toHaveTextContent("3");
  expect(getItem(full, "Node Affinity Policy")).toHaveTextContent("Ignore");
  expect(getItem(full, "Node Taints Policy")).toHaveTextContent("Honor");
  expect(getItem(full, "Match Label Keys")).toHaveTextContent("pod-template-hash");

  expect(getItem(minimal, "Topology Key")).toHaveTextContent("kubernetes.io/hostname");
  expect(getItem(minimal, "Max Skew")).toHaveTextContent("2");
  expect(getItem(minimal, "When Unsatisfiable")).toHaveTextContent("ScheduleAnyway");
  expect(getItem(minimal, "Label Selector").textContent).toBe("");

  for (const name of ["Min Domains", "Node Affinity Policy", "Node Taints Policy", "Match Label Keys"]) {
    expect(within(minimal).queryByText(name)).not.toBeInTheDocument();
  }
}

describe("topology spread constraints and scheduling gates", () => {
  it("shows every constraint of a pod, with the optional fields that are set", () => {
    const render = renderFor(getDiForUnitTesting());

    render(<PodDetails object={createPod({ topologySpreadConstraints: constraints })} />);

    expect(screen.getByText("Topology Spread Constraints")).toBeInTheDocument();
    expect(screen.queryByTestId("topology-spread-constraint")).not.toBeInTheDocument();

    fireEvent.click(within(getItem(document.body, "Topology Spread Constraints")).getByTestId("drawer-param-toggler"));

    expectConstraints();
  });

  it("shows every constraint of the pod template of a deployment", () => {
    const render = renderFor(getDiForUnitTesting());

    render(
      <PodDetailsTopologySpreadConstraints workload={createDeployment({ topologySpreadConstraints: constraints })} />,
    );

    fireEvent.click(screen.getByTestId("drawer-param-toggler"));

    expectConstraints();
  });

  it("shows All for an empty label selector", () => {
    const render = renderFor(getDiForUnitTesting());
    const pod = createPod({
      topologySpreadConstraints: [
        { maxSkew: 1, topologyKey: "kubernetes.io/hostname", whenUnsatisfiable: "DoNotSchedule", labelSelector: {} },
      ],
    });

    render(<PodDetailsTopologySpreadConstraints workload={pod} />);
    fireEvent.click(screen.getByTestId("drawer-param-toggler"));

    expect(getItem(document.body, "Label Selector")).toHaveTextContent("All");
  });

  it("shows the scheduling gates of a gated pod and SchedulingGated as its status", () => {
    const render = renderFor(getDiForUnitTesting());
    const pod = createPod(
      { schedulingGates: [{ name: "example.com/quota" }, { name: "example.com/approval" }] },
      gatedStatus,
    );

    render(<PodDetails object={pod} />);

    const gates = getItem(document.body, "Scheduling Gates");

    expect(gates).toHaveTextContent("example.com/quota");
    expect(gates).toHaveTextContent("example.com/approval");
    expect(getItem(document.body, "Status")).toHaveTextContent("SchedulingGated");
    expect(getPodStatusMessage(pod)).toBe("SchedulingGated");
    expect(pod.getStatusMessage()).toBe("Pending");
  });

  it("hides the constraints and the gates of a pod with neither", () => {
    const render = renderFor(getDiForUnitTesting());

    render(<PodDetails object={createPod({})} />);

    expect(screen.queryByText("Topology Spread Constraints")).not.toBeInTheDocument();
    expect(screen.queryByText("Scheduling Gates")).not.toBeInTheDocument();
    expect(getItem(document.body, "Status")).toHaveTextContent("Pending");
  });

  it("hides the constraints of a deployment without them", () => {
    const render = renderFor(getDiForUnitTesting());

    render(<PodDetailsTopologySpreadConstraints workload={createDeployment({})} />);

    expect(screen.queryByText("Topology Spread Constraints")).not.toBeInTheDocument();
  });
});

describe("getPodStatusMessage", () => {
  it("keeps the status of a pod that is gated but already being deleted", () => {
    const pod = createPod({ schedulingGates: [{ name: "example.com/quota" }] }, gatedStatus, {
      deletionTimestamp: "2026-12-17T00:00:00Z",
      finalizers: ["example.com/finalizer"],
    });

    expect(getPodStatusMessage(pod)).toBe("Finalizing");
  });

  it("keeps Pending for a pod the scheduler cannot place", () => {
    const pod = createPod(
      {},
      {
        ...pendingStatus,
        conditions: [{ type: "PodScheduled", status: "False", reason: "Unschedulable" }],
      },
    );

    expect(getPodStatusMessage(pod)).toBe("Pending");
  });
});
