/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "../kube-object";

import type { LabelSelector, NamespaceScopedMetadata } from "../api-types";
import type { PersistentVolumeClaimTemplateSpec } from "../types/persistent-volume-claim-template-spec";
import type { PodTemplateSpec } from "../types/pod-template-spec";

/**
 * What happens to the PersistentVolumeClaims of a StatefulSet: `Retain` keeps them, `Delete` deletes them.
 */
export type PersistentVolumeClaimRetentionPolicyType = "Retain" | "Delete";

export interface StatefulSetPersistentVolumeClaimRetentionPolicy {
  /**
   * What happens to the claims when the StatefulSet is deleted. `Retain` when unset.
   */
  whenDeleted?: PersistentVolumeClaimRetentionPolicyType;
  /**
   * What happens to the claims of the replicas removed when the StatefulSet is scaled down. `Retain` when unset.
   */
  whenScaled?: PersistentVolumeClaimRetentionPolicyType;
}

export interface StatefulSetOrdinals {
  /**
   * The number of the first replica. The replicas are numbered from it, `start` to `start + replicas - 1`.
   */
  start: number;
}

export interface StatefulSetSpec {
  serviceName: string;
  replicas: number;
  selector: LabelSelector;
  template: PodTemplateSpec;
  volumeClaimTemplates: PersistentVolumeClaimTemplateSpec[];
  persistentVolumeClaimRetentionPolicy?: StatefulSetPersistentVolumeClaimRetentionPolicy;
  ordinals?: StatefulSetOrdinals;
}

export interface StatefulSetStatus {
  observedGeneration: number;
  replicas: number;
  currentReplicas: number;
  readyReplicas: number;
  currentRevision: string;
  updateRevision: string;
  collisionCount: number;
}

export class StatefulSet extends KubeObject<NamespaceScopedMetadata, StatefulSetStatus, StatefulSetSpec> {
  static readonly kind = "StatefulSet";

  static readonly namespaced = true;

  static readonly apiBase = "/apis/apps/v1/statefulsets";

  getSelectors(): string[] {
    return KubeObject.stringifyLabels(this.spec.selector.matchLabels);
  }

  getNodeSelectors(): string[] {
    return KubeObject.stringifyLabels(this.spec.template.spec?.nodeSelector);
  }

  getTemplateLabels(): string[] {
    return KubeObject.stringifyLabels(this.spec.template.metadata?.labels);
  }

  getTolerations() {
    return this.spec.template.spec?.tolerations ?? [];
  }

  getTopologySpreadConstraints() {
    return this.spec.template.spec?.topologySpreadConstraints ?? [];
  }

  getAffinity() {
    return this.spec.template.spec?.affinity ?? {};
  }

  getAffinityNumber() {
    return Object.keys(this.getAffinity()).length;
  }

  getReplicas() {
    return this.spec.replicas || 0;
  }

  /**
   * The PVC retention policy, each field `Retain` when unset, as the API server defaults it.
   */
  getPersistentVolumeClaimRetentionPolicy(): Required<StatefulSetPersistentVolumeClaimRetentionPolicy> {
    const { whenDeleted = "Retain", whenScaled = "Retain" } = this.spec.persistentVolumeClaimRetentionPolicy ?? {};

    return { whenDeleted, whenScaled };
  }

  /**
   * The number of the first replica, 0 when `ordinals` is unset.
   */
  getStartOrdinal() {
    return this.spec.ordinals?.start ?? 0;
  }

  getImages() {
    const containers = this.spec.template?.spec?.containers ?? [];

    return containers.map((container) => container.image);
  }
}
