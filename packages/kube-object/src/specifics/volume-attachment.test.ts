/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { VolumeAttachment } from "./volume-attachment";

import type { ClusterScopedMetadata, KubeJsonApiData } from "../api-types";
import type { VolumeAttachmentSpec, VolumeAttachmentStatus } from "./volume-attachment";

const volumeAttachment = (
  data: Partial<KubeJsonApiData<ClusterScopedMetadata, VolumeAttachmentStatus, VolumeAttachmentSpec>> = {},
) =>
  new VolumeAttachment({
    apiVersion: "storage.k8s.io/v1",
    kind: "VolumeAttachment",
    metadata: {
      name: "csi-0123456789abcdef",
      resourceVersion: "1",
      uid: "csi-0123456789abcdef",
      selfLink: "/apis/storage.k8s.io/v1/volumeattachments/csi-0123456789abcdef",
    },
    spec: {
      attacher: "ebs.csi.aws.com",
      nodeName: "worker-1",
      source: { persistentVolumeName: "pvc-1" },
    },
    ...data,
  });

describe("VolumeAttachment", () => {
  it("gives the attacher, the node and the PersistentVolume of its spec", () => {
    const attachment = volumeAttachment();

    expect(attachment.getAttacher()).toBe("ebs.csi.aws.com");
    expect(attachment.getNodeName()).toBe("worker-1");
    expect(attachment.getPersistentVolumeName()).toBe("pvc-1");
    expect(attachment.getInlineVolumeSpec()).toBeUndefined();
  });

  it("gives the inline volume spec of a migrated inline volume", () => {
    const attachment = volumeAttachment({
      spec: {
        attacher: "ebs.csi.aws.com",
        nodeName: "worker-1",
        source: { inlineVolumeSpec: { accessModes: ["ReadWriteOnce"] } },
      },
    });

    expect(attachment.getPersistentVolumeName()).toBeUndefined();
    expect(attachment.getInlineVolumeSpec()).toEqual({ accessModes: ["ReadWriteOnce"] });
  });

  it("is not attached, with no metadata and no error, before the attacher reports a status", () => {
    const attachment = volumeAttachment();

    expect(attachment.isAttached()).toBe(false);
    expect(attachment.getAttachmentMetadata()).toEqual({});
    expect(attachment.getAttachError()).toBeUndefined();
    expect(attachment.getDetachError()).toBeUndefined();
  });

  it("gives the status the attacher reports", () => {
    const attachError = { time: "2026-12-17T10:00:00Z", message: "rpc error: timeout", errorCode: 4 };
    const detachError = { message: "volume is busy" };
    const attachment = volumeAttachment({
      status: {
        attached: true,
        attachmentMetadata: { devicePath: "/dev/xvdba" },
        attachError,
        detachError,
      },
    });

    expect(attachment.isAttached()).toBe(true);
    expect(attachment.getAttachmentMetadata()).toEqual({ devicePath: "/dev/xvdba" });
    expect(attachment.getAttachError()).toEqual(attachError);
    expect(attachment.getDetachError()).toEqual(detachError);
  });
});
