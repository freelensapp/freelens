/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "@testing-library/jest-dom/vitest";
import { PersistentVolumeClaim } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import { PersistentVolumeClaimDetails } from "./volume-claim-details";

import type { KubeJsonApiDataFor } from "@freelensapp/kube-object";
import type { StrictReactNode } from "@freelensapp/utilities";

import type { RenderResult } from "@testing-library/react";

import type { DiRender } from "../test-utils/renderFor";

vi.mock("@freelensapp/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@freelensapp/routing")>()),
  Link: ({ children }: { children: StrictReactNode }) => children,
}));

const pendingClaim: KubeJsonApiDataFor<PersistentVolumeClaim> = {
  apiVersion: "v1",
  kind: "PersistentVolumeClaim",
  metadata: {
    name: "some-claim",
    namespace: "default",
    resourceVersion: "1",
    uid: "some-claim-uid",
    selfLink: "/api/v1/namespaces/default/persistentvolumeclaims/some-claim",
  },
  spec: {
    accessModes: ["ReadWriteOnce"],
    storageClassName: "csi-hostpath-sc",
    resources: { requests: { storage: "1Gi" } },
  },
  status: {
    phase: "Pending",
  },
};

const boundClaim: KubeJsonApiDataFor<PersistentVolumeClaim> = {
  ...pendingClaim,
  spec: {
    ...pendingClaim.spec,
    resources: { requests: { storage: "4Gi" } },
    volumeAttributesClassName: "gold",
    volumeName: "pvc-some-claim-uid",
  },
  status: {
    phase: "Bound",
    accessModes: ["ReadWriteOnce", "ReadOnlyMany"],
    capacity: { storage: "2Gi" },
    allocatedResources: { storage: "4Gi" },
    allocatedResourceStatuses: { storage: "ControllerResizeInfeasible" },
    currentVolumeAttributesClassName: "silver",
    modifyVolumeStatus: {
      targetVolumeAttributesClassName: "gold",
      status: "InProgress",
    },
    conditions: [
      {
        type: "ControllerResizeError",
        status: "True",
        lastTransitionTime: "2026-12-17T10:00:00Z",
        message: "resize volume failed: the driver does not support expansion",
      },
      {
        type: "Unused",
        status: "True",
        lastTransitionTime: "2026-12-17T09:00:00Z",
        reason: "NoPodsUsingPVC",
      },
    ],
  },
};

// The tooltips of the conditions render their own "Status" in the document.
const valueOf = (result: RenderResult, name: string) =>
  result.getByText(name, { selector: ".DrawerItem > .name" }).nextSibling;

// The tooltip of a condition repeats its type, so look in the badges only.
const conditionBadge = (result: RenderResult, type: string) =>
  result.getByText(type, { selector: ".conditions .value > div" });

describe("<PersistentVolumeClaimDetails />", () => {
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

  it("shows the status of a bound claim next to what it requests", () => {
    const claim = new PersistentVolumeClaim(boundClaim);
    const result = render(<PersistentVolumeClaimDetails object={claim} />);

    expect(valueOf(result, "Requested Access Modes")).toHaveTextContent("ReadWriteOnce");
    expect(valueOf(result, "Volume Access Modes")).toHaveTextContent("ReadWriteOnce, ReadOnlyMany");
    expect(valueOf(result, "Requested Storage")).toHaveTextContent("4Gi");
    expect(valueOf(result, "Volume Capacity")).toHaveTextContent("2Gi");
    expect(valueOf(result, "Allocated Storage")).toHaveTextContent("4Gi");
    expect(valueOf(result, "Status")).toHaveTextContent("Bound");
  });

  it("shows a failed resize", () => {
    const claim = new PersistentVolumeClaim(boundClaim);
    const result = render(<PersistentVolumeClaimDetails object={claim} />);
    const resizeStatus = result.getByText("ControllerResizeInfeasible");

    expect(resizeStatus).toBeInTheDocument();
    expect(resizeStatus).toHaveClass("error");
  });

  it("shows the volume attributes class requested, current and targeted", () => {
    const claim = new PersistentVolumeClaim(boundClaim);
    const result = render(<PersistentVolumeClaimDetails object={claim} />);

    expect(valueOf(result, "Requested Volume Attributes Class")).toHaveTextContent("gold");
    expect(valueOf(result, "Current Volume Attributes Class")).toHaveTextContent("silver");
    expect(valueOf(result, "Target Volume Attributes Class")).toHaveTextContent("gold");

    const modifyStatus = result.getByText("InProgress");

    expect(modifyStatus).toBeInTheDocument();
    expect(modifyStatus).not.toHaveClass("error");
  });

  it("shows the conditions, including a failed resize and the Unused condition", () => {
    const claim = new PersistentVolumeClaim(boundClaim);
    const result = render(<PersistentVolumeClaimDetails object={claim} />);
    const conditions = result.container.querySelector(".PersistentVolumeClaimDetails .conditions");

    expect(conditions).toHaveTextContent("ControllerResizeError");
    expect(conditions).toHaveTextContent("Unused");
  });

  it("shows the Unused condition of a claim that no pod uses without an error", () => {
    const claim = new PersistentVolumeClaim(boundClaim);
    const result = render(<PersistentVolumeClaimDetails object={claim} />);
    const unused = conditionBadge(result, "Unused");

    expect(unused).toHaveClass("Unused");
    expect(unused).not.toHaveClass("error");
  });

  it("shows the Unused condition of a claim that a pod uses as neutral, not as an error", () => {
    const claim = new PersistentVolumeClaim({
      ...boundClaim,
      status: {
        ...boundClaim.status,
        conditions: [
          {
            type: "Unused",
            status: "False",
            lastTransitionTime: "2026-12-17T09:00:00Z",
          },
        ],
      },
    });
    const result = render(<PersistentVolumeClaimDetails object={claim} />);
    const unused = conditionBadge(result, "Unused");

    expect(unused).toHaveClass("Unused");
    expect(unused).not.toHaveClass("error");
  });

  it("shows any other condition that is False as an error, as for other kinds", () => {
    const claim = new PersistentVolumeClaim({
      ...boundClaim,
      status: {
        ...boundClaim.status,
        conditions: [
          {
            type: "Resizing",
            status: "False",
            lastTransitionTime: "2026-12-17T09:00:00Z",
          },
        ],
      },
    });
    const result = render(<PersistentVolumeClaimDetails object={claim} />);

    expect(conditionBadge(result, "Resizing")).toHaveClass("error");
  });

  it("shows an unknown resize status as it is", () => {
    const claim = new PersistentVolumeClaim({
      ...boundClaim,
      status: { ...boundClaim.status, allocatedResourceStatuses: { storage: "SomeFutureStatus" } },
    });
    const result = render(<PersistentVolumeClaimDetails object={claim} />);
    const resizeStatus = result.getByText("SomeFutureStatus");

    expect(resizeStatus).toBeInTheDocument();
    expect(resizeStatus).not.toHaveClass("error");
  });

  it("hides the status fields a pending claim does not have", () => {
    const claim = new PersistentVolumeClaim(pendingClaim);
    const result = render(<PersistentVolumeClaimDetails object={claim} />);

    expect(valueOf(result, "Requested Access Modes")).toHaveTextContent("ReadWriteOnce");
    expect(valueOf(result, "Requested Storage")).toHaveTextContent("1Gi");
    expect(valueOf(result, "Status")).toHaveTextContent("Pending");

    for (const name of [
      "Volume Access Modes",
      "Volume Capacity",
      "Allocated Storage",
      "Resize Status",
      "Requested Volume Attributes Class",
      "Current Volume Attributes Class",
      "Volume Modification",
      "Target Volume Attributes Class",
      "Conditions",
    ]) {
      expect(result.queryByText(name)).toBeNull();
    }
  });

  it("shows a claim without a status", () => {
    const claim = new PersistentVolumeClaim({ ...pendingClaim, status: undefined });
    const result = render(<PersistentVolumeClaimDetails object={claim} />);

    expect(valueOf(result, "Status")).toHaveTextContent("-");
    expect(result.queryByText("Conditions")).toBeNull();
  });
});
