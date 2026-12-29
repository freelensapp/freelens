/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { Deployment } from "./deployment";

import type { DeploymentStatus } from "./deployment";

const deployment = (status?: Partial<DeploymentStatus>) =>
  new Deployment({
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: "web",
      namespace: "default",
      resourceVersion: "1",
      uid: "web",
      selfLink: "/apis/apps/v1/namespaces/default/deployments/web",
    },
    spec: {
      replicas: 3,
      selector: { matchLabels: { app: "web" } },
      template: { metadata: { labels: { app: "web" } }, spec: { containers: [{ name: "web" }] } },
      strategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: 1, maxSurge: 1 } },
    },
    status: status && { observedGeneration: 1, replicas: 3, updatedReplicas: 3, readyReplicas: 3, ...status },
  });

describe("Deployment", () => {
  describe("getTerminatingReplicas()", () => {
    it("returns the terminating replicas of the status", () => {
      expect(deployment({ terminatingReplicas: 2 }).getTerminatingReplicas()).toBe(2);
    });

    it("returns 0 when the status does not report them, as on a cluster with the feature off", () => {
      expect(deployment({}).getTerminatingReplicas()).toBe(0);
    });

    it("returns 0 without a status", () => {
      expect(deployment().getTerminatingReplicas()).toBe(0);
    });
  });
});
