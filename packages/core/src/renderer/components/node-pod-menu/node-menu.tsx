/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { Node } from "@freelensapp/kube-object";
import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { withInjectables } from "@ogre-tools/injectable-react";
import React from "react";
import { getErrorMessage } from "../../../common/utils/get-error-message";
import { App } from "../../../extensions/common-api";
import openConfirmDialogInjectable, { type OpenConfirmDialog } from "../confirm-dialog/open.injectable";
import createTerminalTabInjectable from "../dock/terminal/create-terminal-tab.injectable";
import sendCommandInjectable, { type SendCommand } from "../dock/terminal/send-command.injectable";
import hideDetailsInjectable, { type HideDetails } from "../kube-detail-params/hide-details.injectable";
import { MenuItem } from "../menu";
import nodeStoreInjectable from "../nodes/store.injectable";

import type { ShowNotification } from "@freelensapp/notifications";

import type { DockTabCreateSpecific } from "../dock/dock/store";
import type { NodeStore } from "../nodes/store";

export interface NodeMenuProps {
  object: any;
  toolbar: boolean;
}

interface Dependencies {
  createTerminalTab: (tabParams: DockTabCreateSpecific) => void;
  sendCommand: SendCommand;
  openConfirmDialog: OpenConfirmDialog;
  hideDetails: HideDetails;
  nodeStore: NodeStore;
  showErrorNotification: ShowNotification;
}

const NonInjectedNodeMenu: React.FC<NodeMenuProps & Dependencies> = (props) => {
  const {
    object,
    toolbar,
    createTerminalTab,
    sendCommand,
    openConfirmDialog,
    hideDetails,
    nodeStore,
    showErrorNotification,
  } = props;

  if (!object) return null;
  let node: Node;

  try {
    node = new Node(object);
  } catch (ex) {
    return null;
  }

  const nodeName = node.getName();
  const kubectlPath = App.Preferences.getKubectlPath() || "kubectl";

  const sendToTerminal = (command: string) => {
    sendCommand(command, {
      enter: true,
      newTab: true,
    }).then(hideDetails);
  };

  const shell = () => {
    createTerminalTab({
      title: `Node: ${nodeName}`,
      node: nodeName,
    });
    hideDetails();
  };

  // The control plane adds or removes the node.kubernetes.io/unschedulable
  // taint itself, as it does after `kubectl cordon`.
  const setUnschedulable = async (unschedulable: boolean) => {
    try {
      await nodeStore.patch(node, { spec: { unschedulable } }, "merge");
    } catch (error) {
      // The API has already notified the user of a refused request (403).
      if (error instanceof JsonApiErrorParsed && error.isUsedForNotification) {
        return;
      }

      showErrorNotification(
        `Failed to ${unschedulable ? "cordon" : "uncordon"} node ${nodeName}: ${getErrorMessage(error)}`,
      );
    }
  };

  const cordon = () => {
    void setUnschedulable(true);
  };

  const unCordon = () => {
    void setUnschedulable(false);
  };

  const drain = () => {
    const command = `${kubectlPath} drain ${nodeName} --delete-emptydir-data --ignore-daemonsets --force`;

    openConfirmDialog({
      ok: () => sendToTerminal(command),
      labelOk: `Drain Node`,
      message: (
        <p>
          {"Are you sure you want to drain "}
          <b>{nodeName}</b>?
        </p>
      ),
    });
  };

  return (
    <>
      <MenuItem onClick={shell}>
        <Icon svg="ssh" interactive={toolbar} tooltip={toolbar && "Node shell"} />
        <span className="title">Shell</span>
      </MenuItem>
      {node.isUnschedulable() ? (
        <MenuItem onClick={unCordon}>
          <Icon material="play_circle_filled" tooltip={toolbar && "Uncordon"} interactive={toolbar} />
          <span className="title">Uncordon</span>
        </MenuItem>
      ) : (
        <MenuItem onClick={cordon}>
          <Icon material="pause_circle_filled" tooltip={toolbar && "Cordon"} interactive={toolbar} />
          <span className="title">Cordon</span>
        </MenuItem>
      )}
      <MenuItem onClick={drain}>
        <Icon material="delete_sweep" tooltip={toolbar && "Drain"} interactive={toolbar} />
        <span className="title">Drain</span>
      </MenuItem>
    </>
  );
};

export const NodeMenu = withInjectables<Dependencies, NodeMenuProps>(NonInjectedNodeMenu, {
  getProps: (di, props) => ({
    ...props,
    createTerminalTab: di.inject(createTerminalTabInjectable),
    sendCommand: di.inject(sendCommandInjectable),
    openConfirmDialog: di.inject(openConfirmDialogInjectable),
    hideDetails: di.inject(hideDetailsInjectable),
    nodeStore: di.inject(nodeStoreInjectable),
    showErrorNotification: di.inject(showErrorNotificationInjectable),
  }),
});
