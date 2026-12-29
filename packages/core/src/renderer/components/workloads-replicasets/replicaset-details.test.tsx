/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ReplicaSet } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { ReplicaSetDetails } from "./replicaset-details";
import replicaSetStoreInjectable from "./store.injectable";

import type { ReplicaSetStatus } from "@freelensapp/kube-object";

import type { DiRender } from "../test-utils/renderFor";
import type { PodStore } from "../workloads-pods/store";
import type { ReplicaSetStore } from "./store";

const createReplicaSet = (status: Partial<ReplicaSetStatus>) =>
  new ReplicaSet({
    apiVersion: "apps/v1",
    kind: "ReplicaSet",
    metadata: {
      name: "web-5d4f8",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/apps/v1/namespaces/default/replicasets/web-5d4f8",
      uid: "web-5d4f8-uid",
    },
    spec: {
      replicas: 0,
      selector: { matchLabels: { app: "web" } },
      template: { metadata: { labels: { app: "web" } }, spec: { containers: [{ name: "web", image: "nginx" }] } },
    },
    status: { replicas: 0, availableReplicas: 0, ...status },
  });

const getReplicas = (container: HTMLElement) =>
  Array.from(container.querySelectorAll(".DrawerItem"))
    .find((element) => element.querySelector(".name")?.textContent === "Replicas")
    ?.querySelector(".value")?.textContent ?? null;

describe("<ReplicaSetDetails />", () => {
  let render: DiRender;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(subscribeStoresInjectable, () => () => () => {});
    di.override(
      podStoreInjectable,
      () =>
        ({
          isLoaded: true,
          getPodKubeMetrics: () => ({ cpu: 0, memory: 0 }),
          loadKubeMetrics: async () => {},
        }) as unknown as PodStore,
    );
    di.override(replicaSetStoreInjectable, () => ({ getChildPods: () => [] }) as unknown as ReplicaSetStore);

    render = renderFor(di);
  });

  it("shows the terminating replicas of a scaled-down ReplicaSet while there are any", () => {
    const { container } = render(<ReplicaSetDetails object={createReplicaSet({ terminatingReplicas: 3 })} />);

    expect(getReplicas(container)).toBe("0 current / 0 desired, 3 terminating");
  });

  it("does not show the terminating replicas when there are none", () => {
    const { container } = render(<ReplicaSetDetails object={createReplicaSet({ terminatingReplicas: 0 })} />);

    expect(getReplicas(container)).toBe("0 current / 0 desired");
  });

  it("does not show the terminating replicas when the status does not report them", () => {
    const { container } = render(<ReplicaSetDetails object={createReplicaSet({})} />);

    expect(getReplicas(container)).toBe("0 current / 0 desired");
  });
});
