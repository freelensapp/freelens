/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { object } from "@freelensapp/utilities";
import { KubeObject } from "../kube-object";

import type {
  BaseKubeObjectCondition,
  LabelSelector,
  NamespaceScopedMetadata,
  TypedLocalObjectReference,
} from "../api-types";
import type { ResourceRequirements } from "../types/resource-requirements";
import type { Pod } from "./pod";

export interface PersistentVolumeClaimSpec {
  accessModes?: string[];
  dataSource?: TypedLocalObjectReference;
  dataSourceRef?: TypedLocalObjectReference;
  resources?: ResourceRequirements;
  selector?: LabelSelector;
  storageClassName?: string;
  /**
   * The name of the VolumeAttributesClass the claim requests.
   */
  volumeAttributesClassName?: string;
  volumeMode?: string;
  volumeName?: string;
}

/**
 * Kubernetes may add values to the lists of known strings below, so each type
 * also takes any other string.
 */
type OpenString = string & {};

export type PersistentVolumeClaimPhase = "Pending" | "Bound" | "Lost" | OpenString;

export type PersistentVolumeClaimConditionType =
  | "Resizing"
  | "FileSystemResizePending"
  | "ControllerResizeError"
  | "NodeResizeError"
  | "ModifyVolumeError"
  | "ModifyingVolume"
  | "Unused"
  | OpenString;

export interface PersistentVolumeClaimCondition extends BaseKubeObjectCondition {
  type: PersistentVolumeClaimConditionType;
  /**
   * The last time the condition was probed.
   */
  lastProbeTime?: string;
}

/**
 * The state of the resize of one resource of a claim.
 */
export type PersistentVolumeClaimResourceStatus =
  | "ControllerResizeInProgress"
  | "ControllerResizeInfeasible"
  | "NodeResizePending"
  | "NodeResizeInProgress"
  | "NodeResizeInfeasible"
  | OpenString;

export interface PersistentVolumeClaimModifyVolumeStatus {
  /**
   * The name of the VolumeAttributesClass the claim is being modified to.
   */
  targetVolumeAttributesClassName?: string;
  status: "Pending" | "InProgress" | "Infeasible" | OpenString;
}

export interface PersistentVolumeClaimStatus {
  phase?: PersistentVolumeClaimPhase;
  /**
   * The access modes of the volume bound to the claim.
   */
  accessModes?: string[];
  /**
   * The resources of the volume bound to the claim.
   */
  capacity?: Partial<Record<string, string>>;
  conditions?: PersistentVolumeClaimCondition[];
  /**
   * The resources allocated to the claim, which can be more than it requests
   * while a resize is in progress.
   */
  allocatedResources?: Partial<Record<string, string>>;
  /**
   * The state of the resize of each resource of the claim.
   */
  allocatedResourceStatuses?: Partial<Record<string, PersistentVolumeClaimResourceStatus>>;
  /**
   * The name of the VolumeAttributesClass the volume of the claim uses.
   */
  currentVolumeAttributesClassName?: string;
  modifyVolumeStatus?: PersistentVolumeClaimModifyVolumeStatus;
}

export class PersistentVolumeClaim extends KubeObject<
  NamespaceScopedMetadata,
  PersistentVolumeClaimStatus,
  PersistentVolumeClaimSpec
> {
  static readonly kind = "PersistentVolumeClaim";

  static readonly namespaced = true;

  static readonly apiBase = "/api/v1/persistentvolumeclaims";

  getPods(pods: Pod[]): Pod[] {
    return pods
      .filter((pod) => pod.getNs() === this.getNs())
      .filter(
        (pod) =>
          pod.getVolumes().filter((volume) => volume.persistentVolumeClaim?.claimName === this.getName()).length > 0,
      );
  }

  getStorage(): string {
    return this.spec.resources?.requests?.storage ?? "-";
  }

  getMatchLabels(): string[] {
    return object.entries(this.spec.selector?.matchLabels).map(([name, val]) => `${name}:${val}`);
  }

  getMatchExpressions() {
    return this.spec.selector?.matchExpressions ?? [];
  }

  getStatus(): string {
    return this.status?.phase ?? "-";
  }
}
