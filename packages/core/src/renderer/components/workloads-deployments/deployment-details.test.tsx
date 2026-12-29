/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Deployment } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import replicaSetStoreInjectable from "../workloads-replicasets/store.injectable";
import { DeploymentDetails } from "./deployment-details";
import deploymentStoreInjectable from "./store.injectable";

import type { DeploymentStatus } from "@freelensapp/kube-object";

import type { DiRender } from "../test-utils/renderFor";
import type { PodStore } from "../workloads-pods/store";
import type { ReplicaSetStore } from "../workloads-replicasets/store";
import type { DeploymentStore } from "./store";

const createDeployment = (status: Partial<DeploymentStatus>) =>
  new Deployment({
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: "web",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/apps/v1/namespaces/default/deployments/web",
      uid: "web-uid",
    },
    spec: {
      replicas: 3,
      selector: { matchLabels: { app: "web" } },
      template: { metadata: { labels: { app: "web" } }, spec: { containers: [{ name: "web", image: "nginx" }] } },
      strategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: 1, maxSurge: 1 } },
    },
    status: {
      observedGeneration: 2,
      replicas: 3,
      updatedReplicas: 3,
      readyReplicas: 3,
      availableReplicas: 3,
      ...status,
    },
  });

const getReplicas = (container: HTMLElement) =>
  Array.from(container.querySelectorAll(".DrawerItem"))
    .find((element) => element.querySelector(".name")?.textContent === "Replicas")
    ?.querySelector(".value")?.textContent ?? null;

describe("<DeploymentDetails />", () => {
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
    di.override(replicaSetStoreInjectable, () => ({ getReplicaSetsByOwner: () => [] }) as unknown as ReplicaSetStore);
    di.override(deploymentStoreInjectable, () => ({ getChildPods: () => [] }) as unknown as DeploymentStore);

    render = renderFor(di);
  });

  it("shows the terminating replicas while there are any", () => {
    const { container } = render(<DeploymentDetails object={createDeployment({ terminatingReplicas: 2 })} />);

    expect(getReplicas(container)).toBe("3 desired, 3 updated, 3 total, 3 available, 0 unavailable, 2 terminating");
  });

  it("does not show the terminating replicas when there are none", () => {
    const { container } = render(<DeploymentDetails object={createDeployment({ terminatingReplicas: 0 })} />);

    expect(getReplicas(container)).toBe("3 desired, 3 updated, 3 total, 3 available, 0 unavailable");
  });

  it("does not show the terminating replicas when the status does not report them", () => {
    const { container } = render(<DeploymentDetails object={createDeployment({})} />);

    expect(getReplicas(container)).toBe("3 desired, 3 updated, 3 total, 3 available, 0 unavailable");
  });
});
