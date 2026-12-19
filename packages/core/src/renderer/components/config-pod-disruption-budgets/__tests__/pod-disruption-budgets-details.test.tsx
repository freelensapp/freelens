/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { PodDisruptionBudget } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { PodDisruptionBudgetDetails } from "../pod-disruption-budgets-details";

import type { PodDisruptionBudgetSpec } from "@freelensapp/kube-object";

const createPdb = (spec: PodDisruptionBudgetSpec) =>
  new PodDisruptionBudget({
    apiVersion: "policy/v1",
    kind: "PodDisruptionBudget",
    metadata: {
      name: "web",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/policy/v1/namespaces/default/poddisruptionbudgets/web",
      uid: "web-uid",
    },
    spec,
    status: { currentHealthy: 2, desiredHealthy: 1, disruptionsAllowed: 1, expectedPods: 2 },
  });

const getValueOf = (container: HTMLElement, name: string) =>
  Array.from(container.querySelectorAll(".DrawerItem"))
    .find((element) => element.querySelector(".name")?.textContent === name)
    ?.querySelector(".value")?.textContent ?? null;

describe("<PodDisruptionBudgetDetails />", () => {
  const render = (pdb: PodDisruptionBudget) =>
    renderFor(getDiForUnitTesting())(<PodDisruptionBudgetDetails object={pdb} />);

  it("shows the unhealthy pod eviction policy of the spec", () => {
    const { container } = render(createPdb({ minAvailable: 1, unhealthyPodEvictionPolicy: "AlwaysAllow" }));

    expect(getValueOf(container, "Unhealthy Pod Eviction Policy")).toBe("AlwaysAllow");
  });

  it("shows IfHealthyBudget without marking it as the default when the spec sets it", () => {
    const { container } = render(createPdb({ minAvailable: 1, unhealthyPodEvictionPolicy: "IfHealthyBudget" }));

    expect(getValueOf(container, "Unhealthy Pod Eviction Policy")).toBe("IfHealthyBudget");
  });

  it("shows IfHealthyBudget as the default when the policy is unset", () => {
    const { container } = render(createPdb({ minAvailable: 1 }));

    expect(getValueOf(container, "Unhealthy Pod Eviction Policy")).toBe("IfHealthyBudget (default)");
  });
});
