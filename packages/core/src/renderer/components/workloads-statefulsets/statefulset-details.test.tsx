/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { StatefulSet } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { StatefulSetDetails } from "./statefulset-details";
import statefulSetStoreInjectable from "./store.injectable";

import type { StatefulSetSpec } from "@freelensapp/kube-object";

import type { DiRender } from "../test-utils/renderFor";
import type { PodStore } from "../workloads-pods/store";
import type { StatefulSetStore } from "./store";

const volumeClaimTemplates: StatefulSetSpec["volumeClaimTemplates"] = [
  {
    metadata: { name: "data" },
    spec: { accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "1Gi" } } },
  },
];

const createStatefulSet = (spec: Partial<StatefulSetSpec>) =>
  new StatefulSet({
    apiVersion: "apps/v1",
    kind: "StatefulSet",
    metadata: {
      name: "db",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/apps/v1/namespaces/default/statefulsets/db",
      uid: "db-uid",
    },
    spec: {
      serviceName: "db",
      replicas: 2,
      selector: { matchLabels: { app: "db" } },
      template: { metadata: { labels: { app: "db" } }, spec: { containers: [{ name: "db", image: "postgres" }] } },
      volumeClaimTemplates,
      ...spec,
    },
  });

const getValueOf = (container: HTMLElement, name: string) =>
  Array.from(container.querySelectorAll(".DrawerItem"))
    .find((element) => element.querySelector(".name")?.textContent === name)
    ?.querySelector(".value")?.textContent ?? null;

describe("<StatefulSetDetails />", () => {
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
    di.override(statefulSetStoreInjectable, () => ({ getChildPods: () => [] }) as unknown as StatefulSetStore);

    render = renderFor(di);
  });

  it("shows the PVC retention policy and the start ordinal", () => {
    const { container } = render(
      <StatefulSetDetails
        object={createStatefulSet({
          persistentVolumeClaimRetentionPolicy: { whenDeleted: "Delete", whenScaled: "Retain" },
          ordinals: { start: 5 },
        })}
      />,
    );

    expect(getValueOf(container, "PVC Retention Policy")).toBe("Delete when deleted, Retain when scaled");
    expect(getValueOf(container, "Start Ordinal")).toBe("5");
  });

  it("shows the start ordinal when ordinals start at 0", () => {
    const { container } = render(<StatefulSetDetails object={createStatefulSet({ ordinals: { start: 0 } })} />);

    expect(getValueOf(container, "Start Ordinal")).toBe("0");
  });

  it("shows the PVC retention policy as Retain when the API server did not default it", () => {
    const { container } = render(<StatefulSetDetails object={createStatefulSet({})} />);

    expect(getValueOf(container, "PVC Retention Policy")).toBe("Retain when deleted, Retain when scaled");
  });

  it("does not show the start ordinal without ordinals", () => {
    const { container } = render(<StatefulSetDetails object={createStatefulSet({})} />);

    expect(getValueOf(container, "Start Ordinal")).toBeNull();
  });

  it("does not show the PVC retention policy without volume claim templates, as it has no claims to apply to", () => {
    const { container } = render(
      <StatefulSetDetails
        object={createStatefulSet({
          volumeClaimTemplates: [],
          persistentVolumeClaimRetentionPolicy: { whenDeleted: "Retain", whenScaled: "Retain" },
        })}
      />,
    );

    expect(getValueOf(container, "PVC Retention Policy")).toBeNull();
  });
});
