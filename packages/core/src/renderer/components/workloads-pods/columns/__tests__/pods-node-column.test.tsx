/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod } from "@freelensapp/kube-object";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../../test-utils/renderFor";
import { podsNodeColumnInjectable } from "../pods-node-column.injectable";

// The setup of the tests replaces withTooltip with a stub that renders the content inline; how many tooltips open is
// what this test is about, so it renders the real ones.
vi.unmock("@freelensapp/tooltip");

describe("pods-node-column", () => {
  it("opens one tooltip when hovering the name of the node", async () => {
    const di = getDiForUnitTesting();

    di.override(storesAndApisCanBeCreatedInjectable, () => true);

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
      spec: { containers: [], nodeName: "some-node" },
    });

    renderFor(di)(di.inject(podsNodeColumnInjectable).content(pod));
    await userEvent.hover(screen.getByText("some-node"));

    expect(screen.getAllByRole("tooltip").map(({ textContent }) => textContent)).toEqual(["some-node"]);
  });
});
