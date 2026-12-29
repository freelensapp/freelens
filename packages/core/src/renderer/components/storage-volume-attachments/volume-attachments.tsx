/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { KubeObjectAge } from "../kube-object/age";
import { LinkToNode, LinkToPersistentVolume } from "../kube-object-link";
import { KubeObjectListLayout } from "../kube-object-list-layout";
import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { WithTooltip } from "../with-tooltip";
import volumeAttachmentStoreInjectable from "./store.injectable";
import styles from "./volume-attachments.module.scss";

import type { VolumeAttachment } from "@freelensapp/kube-object";

import type { VolumeAttachmentStore } from "./store";

enum columnId {
  name = "name",
  attacher = "attacher",
  node = "node",
  persistentVolume = "persistent-volume",
  attached = "attached",
  age = "age",
}

interface Dependencies {
  store: VolumeAttachmentStore;
}

/**
 * Whether the volume is attached, as the ATTACHED column of kubectl, in the
 * color of an error while the attacher reports one.
 */
function renderAttached(volumeAttachment: VolumeAttachment) {
  const error = volumeAttachment.getAttachError() ?? volumeAttachment.getDetachError();
  const attached = volumeAttachment.isAttached();

  return {
    title: <WithTooltip tooltip={error?.message}>{attached ? "Yes" : "No"}</WithTooltip>,
    className: cssNames({
      [styles.hasError]: Boolean(error),
      [styles.isAttached]: !error && attached,
      [styles.isDetached]: !error && !attached,
    }),
  };
}

const NonInjectedVolumeAttachments = observer(({ store }: Dependencies) => (
  <SiblingsInTabLayout>
    <KubeObjectListLayout
      isConfigurable
      tableId="storage_volume_attachments"
      className={styles.list}
      store={store}
      sortingCallbacks={{
        [columnId.name]: (volumeAttachment) => volumeAttachment.getName(),
        [columnId.attacher]: (volumeAttachment) => volumeAttachment.getAttacher(),
        [columnId.node]: (volumeAttachment) => volumeAttachment.getNodeName(),
        [columnId.persistentVolume]: (volumeAttachment) => volumeAttachment.getPersistentVolumeName() ?? "",
        [columnId.attached]: (volumeAttachment) => (volumeAttachment.isAttached() ? 1 : 0),
        [columnId.age]: (volumeAttachment) => -volumeAttachment.getCreationTimestamp(),
      }}
      searchFilters={[
        (volumeAttachment) => volumeAttachment.getSearchFields(),
        (volumeAttachment) => volumeAttachment.getAttacher(),
        (volumeAttachment) => volumeAttachment.getNodeName(),
        (volumeAttachment) => volumeAttachment.getPersistentVolumeName() ?? "",
      ]}
      renderHeaderTitle="Volume Attachments"
      renderTableHeader={[
        { title: "Name", className: styles.name, sortBy: columnId.name, id: columnId.name },
        { title: "Attacher", className: styles.attacher, sortBy: columnId.attacher, id: columnId.attacher },
        { title: "Node", className: styles.node, sortBy: columnId.node, id: columnId.node },
        {
          title: "Persistent Volume",
          className: styles.persistentVolume,
          sortBy: columnId.persistentVolume,
          id: columnId.persistentVolume,
        },
        { title: "Attached", className: styles.attached, sortBy: columnId.attached, id: columnId.attached },
        { title: "Age", className: styles.age, sortBy: columnId.age, id: columnId.age },
      ]}
      renderTableContents={(volumeAttachment) => [
        <WithTooltip>{volumeAttachment.getName()}</WithTooltip>,
        <WithTooltip>{volumeAttachment.getAttacher()}</WithTooltip>,
        <LinkToNode name={volumeAttachment.getNodeName()} />,
        <LinkToPersistentVolume name={volumeAttachment.getPersistentVolumeName()} />,
        renderAttached(volumeAttachment),
        <KubeObjectAge key="age" object={volumeAttachment} />,
      ]}
    />
  </SiblingsInTabLayout>
));

export const VolumeAttachments = withInjectables<Dependencies>(NonInjectedVolumeAttachments, {
  getProps: (di, props) => ({
    ...props,
    store: di.inject(volumeAttachmentStoreInjectable),
  }),
});
