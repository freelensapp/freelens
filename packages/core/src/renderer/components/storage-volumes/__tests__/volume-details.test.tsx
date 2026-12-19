/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "@testing-library/jest-dom/vitest";
import { PersistentVolume } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../common/cluster/cluster";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { PersistentVolumeDetails } from "../volume-details";

import type { StrictReactNode } from "@freelensapp/utilities";

import type { DiRender } from "../../test-utils/renderFor";

vi.mock("@freelensapp/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@freelensapp/routing")>()),
  Link: ({ children }: { children: StrictReactNode }) => children,
}));

const volume = {
  apiVersion: "v1",
  kind: "PersistentVolume",
  metadata: {
    name: "pvc-some-claim-uid",
    resourceVersion: "1",
    uid: "some-volume-uid",
    selfLink: "/api/v1/persistentvolumes/pvc-some-claim-uid",
  },
  spec: {
    accessModes: ["ReadWriteOnce"],
    capacity: { storage: "2Gi" },
    persistentVolumeReclaimPolicy: "Retain",
    storageClassName: "csi-hostpath-sc",
  },
  status: {
    phase: "Released",
  },
};

describe("<PersistentVolumeDetails />", () => {
  let render: DiRender;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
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

    render = renderFor(di);
  });

  it("shows the status message, the last phase transition and the volume attributes class", () => {
    vi.useFakeTimers({ now: new Date("2026-12-17T12:00:00Z"), toFake: ["Date"] });

    try {
      const result = render(
        <PersistentVolumeDetails
          object={
            new PersistentVolume({
              ...volume,
              spec: { ...volume.spec, volumeAttributesClassName: "gold" },
              status: {
                phase: "Failed",
                message: "some recycler error",
                lastPhaseTransitionTime: "2026-12-17T10:00:00Z",
              },
            })
          }
        />,
      );

      expect(result.getByText("Volume Attributes Class").nextSibling).toHaveTextContent("gold");
      expect(result.getByText("Status").nextSibling).toHaveTextContent("Failed");
      expect(result.getByText("Status Message").nextSibling).toHaveTextContent("some recycler error");
      expect(result.getByText("Last Phase Transition").nextSibling).toHaveTextContent("120m ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides the fields a volume does not have", () => {
    const result = render(<PersistentVolumeDetails object={new PersistentVolume(volume)} />);

    expect(result.getByText("Status").nextSibling).toHaveTextContent("Released");
    expect(result.queryByText("Volume Attributes Class")).toBeNull();
    expect(result.queryByText("Status Message")).toBeNull();
    expect(result.queryByText("Last Phase Transition")).toBeNull();
  });
});
