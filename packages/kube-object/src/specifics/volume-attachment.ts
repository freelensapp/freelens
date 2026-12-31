/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "../kube-object";

import type { ClusterScopedMetadata } from "../api-types";
import type { PersistentVolumeSpec } from "./persistent-volume";

export interface VolumeAttachmentSource {
  /**
   * The name of the PersistentVolume to attach.
   */
  persistentVolumeName?: string;

  /**
   * The spec of an inline volume of a Pod, set only for an in-tree volume
   * migrated to a CSI driver.
   */
  inlineVolumeSpec?: PersistentVolumeSpec;
}

export interface VolumeAttachmentSpec {
  /**
   * The name of the CSI driver that attaches the volume.
   */
  attacher: string;
  source: VolumeAttachmentSource;

  /**
   * The node the volume is attached to.
   */
  nodeName: string;
}

export interface VolumeError {
  time?: string;
  message?: string;

  /**
   * The gRPC error code of the CSI driver.
   */
  errorCode?: number;
}

export interface VolumeAttachmentStatus {
  attached: boolean;

  /**
   * What the attacher returned on a successful attach, passed to the later
   * calls of the driver.
   */
  attachmentMetadata?: Partial<Record<string, string>>;
  attachError?: VolumeError;
  detachError?: VolumeError;
}

export class VolumeAttachment extends KubeObject<ClusterScopedMetadata, VolumeAttachmentStatus, VolumeAttachmentSpec> {
  static readonly kind = "VolumeAttachment";

  static readonly namespaced = false;

  static readonly apiBase = "/apis/storage.k8s.io/v1/volumeattachments";

  getAttacher(): string {
    return this.spec.attacher;
  }

  getNodeName(): string {
    return this.spec.nodeName;
  }

  getPersistentVolumeName(): string | undefined {
    return this.spec.source?.persistentVolumeName;
  }

  getInlineVolumeSpec(): PersistentVolumeSpec | undefined {
    return this.spec.source?.inlineVolumeSpec;
  }

  /**
   * Whether the attacher reported the volume attached. A new attachment has
   * no status until the attacher has seen it, and is not attached then.
   */
  isAttached(): boolean {
    return this.status?.attached === true;
  }

  getAttachmentMetadata(): Partial<Record<string, string>> {
    return this.status?.attachmentMetadata ?? {};
  }

  getAttachError(): VolumeError | undefined {
    return this.status?.attachError;
  }

  getDetachError(): VolumeError | undefined {
    return this.status?.detachError;
  }
}
