/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { PodDisruptionBudget } from "./pod-disruption-budget";

import type { PodDisruptionBudgetSpec } from "./pod-disruption-budget";

const pdb = (spec: PodDisruptionBudgetSpec) =>
  new PodDisruptionBudget({
    apiVersion: "policy/v1",
    kind: "PodDisruptionBudget",
    metadata: {
      name: "web",
      namespace: "default",
      resourceVersion: "1",
      uid: "web",
      selfLink: "/apis/policy/v1/namespaces/default/poddisruptionbudgets/web",
    },
    spec,
  });

describe("PodDisruptionBudget", () => {
  describe("getUnhealthyPodEvictionPolicy()", () => {
    it("returns the policy of the spec", () => {
      expect(pdb({ minAvailable: 1, unhealthyPodEvictionPolicy: "AlwaysAllow" }).getUnhealthyPodEvictionPolicy()).toBe(
        "AlwaysAllow",
      );
      expect(
        pdb({ minAvailable: 1, unhealthyPodEvictionPolicy: "IfHealthyBudget" }).getUnhealthyPodEvictionPolicy(),
      ).toBe("IfHealthyBudget");
    });

    it("returns IfHealthyBudget when the policy is unset", () => {
      expect(pdb({ minAvailable: 1 }).getUnhealthyPodEvictionPolicy()).toBe("IfHealthyBudget");
    });
  });
});
