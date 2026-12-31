/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import { Pod } from "@freelensapp/kube-object";
import { showErrorNotificationInjectable, showSuccessNotificationInjectable } from "@freelensapp/notifications";
import { withInjectables } from "@ogre-tools/injectable-react";
import React from "react";
import requestDownloadPodFileInjectable from "../../../features/pod-file-download/renderer/request-download-pod-file.injectable";
import activeEntityInjectable from "../../api/catalog/entity/active.injectable";
import { Dialog } from "../dialog";
import { Input } from "../input";
import PodMenuItem from "./pod-menu-item";

import type { Container } from "@freelensapp/kube-object";
import type { ShowNotification } from "@freelensapp/notifications";

import type { CatalogEntity } from "../../../common/catalog";
import type { RequestDownloadPodFile } from "../../../features/pod-file-download/renderer/request-download-pod-file.injectable";

export interface NonInjectablePodDownloadFileMenuProps {
  object: any;
  toolbar: boolean;
}

interface Dependencies {
  activeEntity: { get(): CatalogEntity | undefined };
  requestDownloadPodFile: RequestDownloadPodFile;
  showSuccessNotification: ShowNotification;
  showErrorNotification: ShowNotification;
}

interface State {
  dialogOpen: boolean;
  remotePath: string;
  containerName: string;
}

class NonInjectablePodDownloadFileMenu extends React.Component<
  NonInjectablePodDownloadFileMenuProps & Dependencies,
  State
> {
  state: State = { dialogOpen: false, remotePath: "", containerName: "" };

  openDialog = (container: Container) => {
    this.setState({ dialogOpen: true, containerName: container.name, remotePath: "" });
  };

  closeDialog = () => {
    this.setState({ dialogOpen: false });
  };

  download = async () => {
    const { object, activeEntity, requestDownloadPodFile, showSuccessNotification, showErrorNotification } = this.props;
    const { remotePath, containerName } = this.state;

    const cluster = activeEntity.get();

    if (!cluster || !remotePath.trim()) {
      return;
    }

    const pod = new Pod(object);

    try {
      await requestDownloadPodFile({
        clusterId: cluster.getId(),
        namespace: pod.getNs() ?? "default",
        podName: pod.getName(),
        containerName,
        remotePath: remotePath.trim(),
      });
      showSuccessNotification(`Downloaded ${remotePath}`);
      this.closeDialog();
    } catch (error) {
      showErrorNotification(`Download failed: ${(error as Error).message}`);
    }
  };

  render() {
    const { object, toolbar } = this.props;
    const { dialogOpen, remotePath } = this.state;

    if (!object) return null;

    let pod: Pod;

    try {
      pod = new Pod(object);
    } catch {
      return null;
    }

    return (
      <>
        <PodMenuItem
          material="download"
          title="Download file…"
          tooltip="Download a file from a container"
          toolbar={toolbar}
          annotations={pod.metadata.annotations}
          containers={pod.getAllContainersWithType()}
          statuses={pod.getContainerStatuses()}
          onMenuItemClick={this.openDialog}
        />
        <Dialog
          isOpen={dialogOpen}
          onClose={this.closeDialog}
          close={this.closeDialog}
          className="PodDownloadFileDialog"
        >
          <div className="title">Download file from container</div>
          <Input
            placeholder="Path in container, e.g. /etc/nginx/nginx.conf"
            value={remotePath}
            onChange={(value) => this.setState({ remotePath: value })}
          />
          <div className="controls">
            <Button primary label="Download" onClick={this.download} />
            <Button label="Cancel" onClick={this.closeDialog} />
          </div>
        </Dialog>
      </>
    );
  }
}

export const PodDownloadFileMenu = withInjectables<Dependencies, NonInjectablePodDownloadFileMenuProps>(
  NonInjectablePodDownloadFileMenu,
  {
    getProps: (di, props) => ({
      ...props,
      activeEntity: di.inject(activeEntityInjectable),
      requestDownloadPodFile: di.inject(requestDownloadPodFileInjectable),
      showSuccessNotification: di.inject(showSuccessNotificationInjectable),
      showErrorNotification: di.inject(showErrorNotificationInjectable),
    }),
  },
);
