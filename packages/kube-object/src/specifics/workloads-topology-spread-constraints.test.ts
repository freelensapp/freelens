/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { DaemonSet } from "./daemon-set";
import { Deployment } from "./deployment";
import { Job } from "./job";
import { ReplicaSet } from "./replica-set";
import { StatefulSet } from "./stateful-set";

import type { PodSpec, TopologySpreadConstraint } from "./pod";

const constraints: TopologySpreadConstraint[] = [
  {
    maxSkew: 1,
    topologyKey: "topology.kubernetes.io/zone",
    whenUnsatisfiable: "DoNotSchedule",
    labelSelector: { matchLabels: { app: "web" } },
  },
];

const metadata = {
  name: "web",
  namespace: "default",
  resourceVersion: "1",
  selfLink: "/apis/apps/v1/namespaces/default/x/web",
  uid: "uid",
};

const spec = (podSpec: PodSpec) => ({
  selector: { matchLabels: { app: "web" } },
  template: { metadata: { labels: { app: "web" } }, spec: podSpec },
});

describe.each([
  [
    "Deployment",
    (podSpec: PodSpec) =>
      new Deployment({ apiVersion: "apps/v1", kind: "Deployment", metadata, spec: spec(podSpec) as never }),
  ],
  [
    "DaemonSet",
    (podSpec: PodSpec) =>
      new DaemonSet({ apiVersion: "apps/v1", kind: "DaemonSet", metadata, spec: spec(podSpec) as never }),
  ],
  [
    "StatefulSet",
    (podSpec: PodSpec) =>
      new StatefulSet({ apiVersion: "apps/v1", kind: "StatefulSet", metadata, spec: spec(podSpec) as never }),
  ],
  [
    "ReplicaSet",
    (podSpec: PodSpec) =>
      new ReplicaSet({ apiVersion: "apps/v1", kind: "ReplicaSet", metadata, spec: spec(podSpec) as never }),
  ],
  [
    "Job",
    (podSpec: PodSpec) => new Job({ apiVersion: "batch/v1", kind: "Job", metadata, spec: spec(podSpec) as never }),
  ],
])("%s.getTopologySpreadConstraints", (_kind, create) => {
  it("returns the constraints of the pod template", () => {
    expect(create({ topologySpreadConstraints: constraints }).getTopologySpreadConstraints()).toStrictEqual(
      constraints,
    );
  });

  it("returns no constraints when the pod template has none", () => {
    expect(create({}).getTopologySpreadConstraints()).toStrictEqual([]);
  });
});
