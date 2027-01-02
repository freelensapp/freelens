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
import apiBaseInjectable from "../../../common/k8s-api/api-base.injectable";
import { getErrorMessage } from "../../../common/utils/get-error-message";
import { installationIdInitializable } from "../../../features/installation-id/common/token";
import { drainingInstallation } from "../../../features/node-drain/common/node-drain";
import openConfirmDialogInjectable, { type OpenConfirmDialog } from "../confirm-dialog/open.injectable";
import createTerminalTabInjectable from "../dock/terminal/create-terminal-tab.injectable";
import hideDetailsInjectable, { type HideDetails } from "../kube-detail-params/hide-details.injectable";
import { MenuItem } from "../menu";
import nodeStoreInjectable from "../nodes/store.injectable";
import navigateToPodsOnNodeInjectable, {
  type NavigateToPodsOnNode,
} from "../workloads-pods/navigate-to-pods-on-node.injectable";

import type { ShowNotification } from "@freelensapp/notifications";

import type { NodeDrainTarget } from "../../../features/node-drain/common/node-drain";
import type { DockTabCreateSpecific } from "../dock/dock/store";
import type { NodeStore } from "../nodes/store";

export interface NodeMenuProps {
  object: any;
  toolbar: boolean;
}

interface Dependencies {
  createTerminalTab: (tabParams: DockTabCreateSpecific) => void;
  openConfirmDialog: OpenConfirmDialog;
  hideDetails: HideDetails;
  nodeStore: NodeStore;
  showErrorNotification: ShowNotification;
  stopNodeDrain: (node: string) => Promise<unknown>;
  installationId: string;
  navigateToPodsOnNode: NavigateToPodsOnNode;
}

const NonInjectedNodeMenu: React.FC<NodeMenuProps & Dependencies> = (props) => {
  const {
    object,
    toolbar,
    createTerminalTab,
    openConfirmDialog,
    hideDetails,
    nodeStore,
    showErrorNotification,
    stopNodeDrain,
    installationId,
    navigateToPodsOnNode,
  } = props;

  if (!object) return null;
  let node: Node;

  try {
    node = new Node(object);
  } catch (ex) {
    return null;
  }

  const nodeName = node.getName();
  // The installation of Freelens that drains the node, if one does.
  const drainer = drainingInstallation(node);
  const drainedHere = drainer === installationId;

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

  // Not while a drain runs: pods could be scheduled back onto the node as kubectl evicts them.
  const unCordon = () => {
    if (drainer) return;
    void setUnschedulable(false);
  };

  const drain = () => {
    const nodeDrain: NodeDrainTarget = { node: nodeName, requestedAt: Date.now() };

    openConfirmDialog({
      ok: () => {
        createTerminalTab({ title: `Drain: ${nodeName}`, nodeDrain });
        hideDetails();
      },
      labelOk: `Drain Node`,
      message: (
        <p>
          {"Are you sure you want to drain "}
          <b>{nodeName}</b>?
        </p>
      ),
    });
  };

  // Only the installation that runs the drain can stop it: elsewhere removing the mark would leave
  // its kubectl running.
  const stopDrain = async () => {
    if (!drainedHere) return;

    try {
      await stopNodeDrain(nodeName);
    } catch (error) {
      showErrorNotification(`Failed to stop draining node ${nodeName}: ${getErrorMessage(error)}`);
    }
  };

  return (
    <>
      <MenuItem onClick={shell}>
        <Icon svg="ssh" interactive={toolbar} tooltip={toolbar && "Node shell"} />
        <span className="title">Shell</span>
      </MenuItem>
      {node.isUnschedulable() ? (
        <MenuItem onClick={unCordon} disabled={Boolean(drainer)}>
          <Icon material="play_circle_filled" tooltip={toolbar && "Uncordon"} interactive={toolbar} />
          <span className="title">Uncordon</span>
        </MenuItem>
      ) : (
        <MenuItem onClick={cordon}>
          <Icon material="pause_circle_filled" tooltip={toolbar && "Cordon"} interactive={toolbar} />
          <span className="title">Cordon</span>
        </MenuItem>
      )}
      {drainer ? (
        <MenuItem onClick={() => void stopDrain()} disabled={!drainedHere}>
          <Icon
            material="stop_circle"
            tooltip={toolbar && (drainedHere ? "Stop draining" : "Drained by another Freelens")}
            interactive={toolbar}
          />
          <span className="title">Stop draining</span>
        </MenuItem>
      ) : (
        <MenuItem onClick={drain}>
          <Icon material="delete_sweep" tooltip={toolbar && "Drain"} interactive={toolbar} />
          <span className="title">Drain</span>
        </MenuItem>
      )}
      <MenuItem onClick={() => navigateToPodsOnNode(nodeName)}>
        <Icon material="format_list_bulleted" tooltip={toolbar && "Pods"} interactive={toolbar} />
        <span className="title">Pods</span>
      </MenuItem>
    </>
  );
};

export const NodeMenu = withInjectables<Dependencies, NodeMenuProps>(NonInjectedNodeMenu, {
  getProps: (di, props) => ({
    ...props,
    createTerminalTab: di.inject(createTerminalTabInjectable),
    openConfirmDialog: di.inject(openConfirmDialogInjectable),
    hideDetails: di.inject(hideDetailsInjectable),
    nodeStore: di.inject(nodeStoreInjectable),
    showErrorNotification: di.inject(showErrorNotificationInjectable),
    stopNodeDrain: (node) => di.inject(apiBaseInjectable).post("/nodes/drain/stop", { data: { node } }),
    installationId: di.inject(installationIdInitializable.stateToken),
    navigateToPodsOnNode: di.inject(navigateToPodsOnNodeInjectable),
  }),
});
