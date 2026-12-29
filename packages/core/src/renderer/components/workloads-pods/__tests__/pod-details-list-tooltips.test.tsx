/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod, ReplicaSet } from "@freelensapp/kube-object";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { PodDetailsList } from "../pod-details-list";
import podStoreInjectable from "../store.injectable";

import type { PodStore } from "../store";

// The setup of the tests replaces withTooltip with a stub that renders the content inline; how many tooltips open is
// what this test is about, so it renders the real ones.
vi.unmock("@freelensapp/tooltip");

const metadata = (name: string, kind: string) => ({
  name,
  namespace: "some-namespace",
  resourceVersion: "1",
  uid: `${name}-uid`,
  selfLink: `/api/v1/namespaces/some-namespace/${kind}/${name}`,
});
const pod = new Pod({
  apiVersion: "v1",
  kind: "Pod",
  metadata: metadata("some-pod", "pods"),
  spec: { containers: [{ name: "main" }], nodeName: "some-node" },
});
const replicaSet = new ReplicaSet({
  apiVersion: "apps/v1",
  kind: "ReplicaSet",
  metadata: metadata("some-replica-set", "replicasets"),
  spec: { selector: { matchLabels: {} } },
});

describe("the tooltips of <PodDetailsList />", () => {
  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(
      podStoreInjectable,
      () =>
        ({
          isLoaded: true,
          getPodKubeMetrics: () => ({ cpu: 0, memory: 0 }),
          loadKubeMetrics: async () => {},
        }) as unknown as PodStore,
    );
    renderFor(di)(<PodDetailsList pods={[pod]} owner={replicaSet} />);
  });

  it.each(["some-pod", "some-node", "some-namespace"])("opens one when hovering %s", async (name) => {
    await userEvent.hover(screen.getByText(name));

    expect(screen.getAllByRole("tooltip").map(({ textContent }) => textContent)).toEqual([name]);
  });
});
