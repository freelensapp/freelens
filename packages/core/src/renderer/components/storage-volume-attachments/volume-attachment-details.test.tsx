/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { VolumeAttachment } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { formatVolumeErrorCode, VolumeAttachmentDetails } from "./volume-attachment-details";

import type {
  ClusterScopedMetadata,
  KubeJsonApiData,
  VolumeAttachmentSpec,
  VolumeAttachmentStatus,
} from "@freelensapp/kube-object";

import type { RenderResult } from "@testing-library/react";

import type { DiRender } from "../test-utils/renderFor";

vi.mock("../kube-object-link", () => ({
  LinkToNode: ({ name }: { name?: string }) => <span data-testid="link-to-node">{name}</span>,
  LinkToPersistentVolume: ({ name }: { name?: string }) => <span data-testid="link-to-persistent-volume">{name}</span>,
}));

type VolumeAttachmentData = KubeJsonApiData<ClusterScopedMetadata, VolumeAttachmentStatus, VolumeAttachmentSpec>;

const volumeAttachmentData: VolumeAttachmentData = {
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
    source: { persistentVolumeName: "pvc-0a1b2c3d" },
  },
};

describe("VolumeAttachmentDetails", () => {
  let render: DiRender;
  let result: RenderResult;

  const renderDetails = (data: Partial<VolumeAttachmentData>) => {
    result = render(<VolumeAttachmentDetails object={new VolumeAttachment({ ...volumeAttachmentData, ...data })} />);
  };

  beforeEach(() => {
    render = renderFor(getDiForUnitTesting());
  });

  describe("given an attachment of a PersistentVolume that the attacher has attached", () => {
    beforeEach(() => {
      renderDetails({
        status: {
          attached: true,
          attachmentMetadata: { devicePath: "/dev/xvdba" },
        },
      });
    });

    it("shows the attacher", () => {
      expect(result.getByText("ebs.csi.aws.com")).toBeInTheDocument();
    });

    it("links to the node and to the PersistentVolume", () => {
      expect(result.getByTestId("link-to-node")).toHaveTextContent("worker-1");
      expect(result.getByTestId("link-to-persistent-volume")).toHaveTextContent("pvc-0a1b2c3d");
    });

    it("shows that the volume is attached", () => {
      expect(result.getByText("Attached").nextSibling).toHaveTextContent("Yes");
    });

    it("shows the attachment metadata", () => {
      expect(result.getByText("Attachment Metadata")).toBeInTheDocument();
      expect(result.getByText("devicePath").nextSibling).toHaveTextContent("/dev/xvdba");
    });

    it("shows neither an inline volume spec nor an error", () => {
      expect(result.queryByText("Inline Volume Spec")).not.toBeInTheDocument();
      expect(result.queryByText("Attach Error")).not.toBeInTheDocument();
      expect(result.queryByText("Detach Error")).not.toBeInTheDocument();
    });
  });

  describe("given an attachment the attacher has not seen yet", () => {
    beforeEach(() => {
      renderDetails({});
    });

    it("shows that the volume is not attached", () => {
      expect(result.getByText("Attached").nextSibling).toHaveTextContent("No");
    });

    it("shows no attachment metadata", () => {
      expect(result.queryByText("Attachment Metadata")).not.toBeInTheDocument();
    });
  });

  describe("given an attachment of a migrated inline volume", () => {
    beforeEach(() => {
      renderDetails({
        spec: {
          attacher: "ebs.csi.aws.com",
          nodeName: "worker-1",
          source: {
            inlineVolumeSpec: {
              accessModes: ["ReadWriteOnce"],
              capacity: { storage: "10Gi" },
              volumeMode: "Filesystem",
              csi: { driver: "ebs.csi.aws.com", volumeHandle: "vol-0123", fsType: "ext4", readOnly: false },
            } as VolumeAttachmentSpec["source"]["inlineVolumeSpec"],
          },
        },
      });
    });

    it("shows no PersistentVolume", () => {
      expect(result.queryByText("Persistent Volume")).not.toBeInTheDocument();
      expect(result.queryByTestId("link-to-persistent-volume")).not.toBeInTheDocument();
    });

    it("shows the fields of the inline volume spec", () => {
      expect(result.getByText("Inline Volume Spec")).toBeInTheDocument();
      expect(result.getByText("Access Modes").nextSibling).toHaveTextContent("ReadWriteOnce");
      expect(result.getByText("Capacity").nextSibling).toHaveTextContent("storage: 10Gi");
      expect(result.getByText("Volume Mode").nextSibling).toHaveTextContent("Filesystem");
    });

    it("shows the source of the inline volume with its fields", () => {
      const source = result.getByTestId("inline-volume-source-csi");

      expect(source).toHaveTextContent("driver: ebs.csi.aws.com");
      expect(source).toHaveTextContent("volumeHandle: vol-0123");
      expect(source).toHaveTextContent("fsType: ext4");
      expect(source).toHaveTextContent("readOnly: false");
    });
  });

  describe("given an attachment with an attach and a detach error", () => {
    beforeEach(() => {
      renderDetails({
        status: {
          attached: false,
          attachError: {
            time: "2026-12-17T10:00:00Z",
            message: "rpc error: code = DeadlineExceeded desc = context deadline exceeded",
            errorCode: 4,
          },
          detachError: {
            message: "volume is still mounted",
          },
        },
      });
    });

    it("shows the attach error with its message and its gRPC code", () => {
      expect(result.getByText("Attach Error")).toBeInTheDocument();
      expect(
        result.getByText("rpc error: code = DeadlineExceeded desc = context deadline exceeded"),
      ).toBeInTheDocument();
      expect(result.getByText("4 (DeadlineExceeded)")).toBeInTheDocument();
    });

    it("shows the time of the attach error only, as the detach error has none", () => {
      expect(result.getAllByText("Time")).toHaveLength(1);
    });

    it("shows the detach error with its message and without a code", () => {
      expect(result.getByText("Detach Error")).toBeInTheDocument();
      expect(result.getByText("volume is still mounted")).toBeInTheDocument();
      expect(result.getAllByText("Error Code")).toHaveLength(1);
    });
  });
});

describe("formatVolumeErrorCode", () => {
  it.each([
    [0, "0 (OK)"],
    [5, "5 (NotFound)"],
    [16, "16 (Unauthenticated)"],
    [42, "42"],
  ])("formats %d as %s", (errorCode, text) => {
    expect(formatVolumeErrorCode(errorCode)).toBe(text);
  });
});
