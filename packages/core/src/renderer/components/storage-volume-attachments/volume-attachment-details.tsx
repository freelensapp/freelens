/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observer } from "mobx-react";
import { DrawerItem, DrawerTitle } from "../drawer";
import { DurationAbsoluteTimestamp } from "../events";
import { LinkToNode, LinkToPersistentVolume } from "../kube-object-link";
import styles from "./volume-attachment-details.module.scss";

import type { PersistentVolumeSpec, VolumeAttachment, VolumeError } from "@freelensapp/kube-object";

import type { KubeObjectDetailsProps } from "../kube-object-details";

export interface VolumeAttachmentDetailsProps extends KubeObjectDetailsProps<VolumeAttachment> {}

/**
 * The names of the gRPC status codes, which a CSI driver returns as the
 * `errorCode` of an attach or a detach error.
 */
const grpcCodeNames = [
  "OK",
  "Canceled",
  "Unknown",
  "InvalidArgument",
  "DeadlineExceeded",
  "NotFound",
  "AlreadyExists",
  "PermissionDenied",
  "ResourceExhausted",
  "FailedPrecondition",
  "Aborted",
  "OutOfRange",
  "Unimplemented",
  "Internal",
  "Unavailable",
  "DataLoss",
  "Unauthenticated",
];

export function formatVolumeErrorCode(errorCode: number): string {
  const name = grpcCodeNames[errorCode];

  return name ? `${errorCode} (${name})` : String(errorCode);
}

/**
 * The fields of a PersistentVolume spec that are not the source of the
 * volume. Every other field of an inline volume spec is a volume source, such
 * as `csi` or one of the in-tree ones migrated to a CSI driver.
 */
const inlineVolumeSpecFields = new Set([
  "accessModes",
  "capacity",
  "claimRef",
  "mountOptions",
  "nodeAffinity",
  "persistentVolumeReclaimPolicy",
  "storageClassName",
  "volumeAttributesClassName",
  "volumeMode",
]);

function formatValue(value: unknown): string {
  return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
}

function InlineVolumeSpec({ spec }: { spec: PersistentVolumeSpec }) {
  const { accessModes, capacity, mountOptions, volumeMode } = spec;
  const sources = Object.entries(spec as Record<string, unknown>).filter(
    ([field, value]) => !inlineVolumeSpecFields.has(field) && value !== undefined && value !== null,
  );

  return (
    <>
      <DrawerTitle>Inline Volume Spec</DrawerTitle>
      <DrawerItem name="Access Modes" hidden={!accessModes?.length}>
        {accessModes?.join(", ")}
      </DrawerItem>
      <DrawerItem name="Capacity" hidden={!capacity || Object.keys(capacity).length === 0}>
        {Object.entries(capacity ?? {})
          .map(([resource, quantity]) => `${resource}: ${quantity}`)
          .join(", ")}
      </DrawerItem>
      <DrawerItem name="Volume Mode" hidden={!volumeMode}>
        {volumeMode}
      </DrawerItem>
      <DrawerItem name="Mount Options" hidden={!mountOptions?.length}>
        {mountOptions?.join(", ")}
      </DrawerItem>
      {sources.map(([source, value]) => (
        <DrawerItem key={source} name={source} data-testid={`inline-volume-source-${source}`}>
          {typeof value === "object" ? (
            Object.entries(value as Record<string, unknown>).map(([field, fieldValue]) => (
              <div key={field}>
                {field}: {formatValue(fieldValue)}
              </div>
            ))
          ) : (
            <div>{formatValue(value)}</div>
          )}
        </DrawerItem>
      ))}
    </>
  );
}

function VolumeErrorDetails({ title, error }: { title: string; error: VolumeError }) {
  return (
    <>
      <DrawerTitle>{title}</DrawerTitle>
      <DrawerItem name="Time" hidden={!error.time}>
        <DurationAbsoluteTimestamp timestamp={error.time} />
      </DrawerItem>
      <DrawerItem name="Message" hidden={!error.message} className={styles.errorMessage}>
        {error.message}
      </DrawerItem>
      <DrawerItem name="Error Code" hidden={error.errorCode === undefined}>
        {error.errorCode !== undefined && formatVolumeErrorCode(error.errorCode)}
      </DrawerItem>
    </>
  );
}

export const VolumeAttachmentDetails = observer(({ object: volumeAttachment }: VolumeAttachmentDetailsProps) => {
  if (!volumeAttachment) {
    return null;
  }

  const persistentVolumeName = volumeAttachment.getPersistentVolumeName();
  const inlineVolumeSpec = volumeAttachment.getInlineVolumeSpec();
  const attachmentMetadata = Object.entries(volumeAttachment.getAttachmentMetadata());
  const attachError = volumeAttachment.getAttachError();
  const detachError = volumeAttachment.getDetachError();

  return (
    <div className="VolumeAttachmentDetails">
      <DrawerItem name="Attacher">{volumeAttachment.getAttacher()}</DrawerItem>
      <DrawerItem name="Node">
        <LinkToNode name={volumeAttachment.getNodeName()} />
      </DrawerItem>
      <DrawerItem name="Persistent Volume" hidden={!persistentVolumeName}>
        <LinkToPersistentVolume name={persistentVolumeName} />
      </DrawerItem>
      <DrawerItem name="Attached">{volumeAttachment.isAttached() ? "Yes" : "No"}</DrawerItem>

      {inlineVolumeSpec && <InlineVolumeSpec spec={inlineVolumeSpec} />}

      {attachmentMetadata.length > 0 && (
        <>
          <DrawerTitle>Attachment Metadata</DrawerTitle>
          {attachmentMetadata.map(([key, value]) => (
            <DrawerItem key={key} name={key}>
              {value}
            </DrawerItem>
          ))}
        </>
      )}

      {attachError && <VolumeErrorDetails title="Attach Error" error={attachError} />}
      {detachError && <VolumeErrorDetails title="Detach Error" error={detachError} />}
    </div>
  );
});
