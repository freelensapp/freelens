/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { ReplicaSet } from "./replica-set";

import type { ReplicaSetStatus } from "./replica-set";

const replicaSet = (status?: Partial<ReplicaSetStatus>) =>
  new ReplicaSet({
    apiVersion: "apps/v1",
    kind: "ReplicaSet",
    metadata: {
      name: "web-5d4f8",
      namespace: "default",
      resourceVersion: "1",
      uid: "web-5d4f8",
      selfLink: "/apis/apps/v1/namespaces/default/replicasets/web-5d4f8",
    },
    spec: { replicas: 0, selector: { matchLabels: { app: "web" } } },
    status: status && { replicas: 0, ...status },
  });

describe("ReplicaSet", () => {
  describe("getTerminating()", () => {
    it("returns the terminating replicas of the status", () => {
      expect(replicaSet({ terminatingReplicas: 3 }).getTerminating()).toBe(3);
    });

    it("returns 0 when the status does not report them, as on a cluster with the feature off", () => {
      expect(replicaSet({}).getTerminating()).toBe(0);
    });

    it("returns 0 without a status", () => {
      expect(replicaSet().getTerminating()).toBe(0);
    });
  });
});
