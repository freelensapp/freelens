/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ReplicaSet } from "@freelensapp/kube-object";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../common/cluster/cluster";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { DeploymentReplicaSets } from "../deployment-replicasets";

// The setup of the tests replaces withTooltip with a stub that renders the content inline; how many tooltips open is
// what this test is about, so it renders the real ones.
vi.unmock("@freelensapp/tooltip");

const replicaSet = new ReplicaSet({
  apiVersion: "apps/v1",
  kind: "ReplicaSet",
  metadata: {
    name: "some-replica-set",
    namespace: "some-namespace",
    resourceVersion: "1",
    uid: "some-replica-set-uid",
    selfLink: "/apis/apps/v1/namespaces/some-namespace/replicasets/some-replica-set",
  },
  spec: { selector: { matchLabels: {} } },
});

describe("the tooltips of <DeploymentReplicaSets />", () => {
  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );
    renderFor(di)(<DeploymentReplicaSets replicaSets={[replicaSet]} />);
  });

  it.each(["some-replica-set", "some-namespace"])("opens one when hovering %s", async (name) => {
    await userEvent.hover(screen.getByText(name));

    expect(screen.getAllByRole("tooltip").map(({ textContent }) => textContent)).toEqual([name]);
  });
});
