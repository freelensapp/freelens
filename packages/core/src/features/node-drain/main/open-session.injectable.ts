/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import emitAppEventInjectable from "../../../common/app-event-bus/emit-event.injectable";
import appNameInjectable from "../../../common/vars/app-name.injectable";
import isMacInjectable from "../../../common/vars/is-mac.injectable";
import isWindowsInjectable from "../../../common/vars/is-windows.injectable";
import freelensProxyTokenInjectable from "../../../main/freelens-proxy/freelens-proxy-token.injectable";
import statInjectable from "../../../main/fs/stat.injectable";
import computeUserShellEnvironmentInjectable from "../../../main/kube-tools/compute-user-shell-environment.injectable";
import getUserShellInjectable from "../../../main/kube-tools/get-user-shell.injectable";
import resolveKubeToolsInjectable from "../../../main/kube-tools/resolve-kube-tools.injectable";
import kubeconfigManagerInjectable from "../../../main/kubeconfig-manager/kubeconfig-manager.injectable";
import createKubectlInjectable from "../../../main/kubectl/create-kubectl.injectable";
import shellSessionProcessesInjectable from "../../../main/shell-session/processes.injectable";
import {
  kubectlStatusOptionsFor,
  messageOfError,
  terminalStatusReporterFor,
} from "../../../main/shell-session/send-terminal-status";
import shellSessionEnvsInjectable from "../../../main/shell-session/shell-envs.injectable";
import spawnPtyInjectable from "../../../main/shell-session/spawn-pty.injectable";
import { closedDuring, websocketClosedSignal } from "../../../main/shell-session/websocket-closed";
import { installationIdInitializable } from "../../installation-id/common/token";
import getHttpsProxyInjectable from "../../proxy-password/main/get-https-proxy.injectable";
import { buildVersionInitializable } from "../../vars/build-version/common/token";
import drainAnnotationInjectable from "./drain-annotation.injectable";
import nodeDrainsInjectable, { nodeDrainKey } from "./node-drains.injectable";
import { NodeDrainShellSession } from "./shell-session";

import type WebSocket from "ws";

import type { Cluster } from "../../../common/cluster/cluster";
import type { NodeDrainTarget } from "../common/node-drain";

export interface OpenNodeDrainSessionArgs {
  websocket: WebSocket;
  cluster: Cluster;
  tabId: string;
  nodeDrain: NodeDrainTarget;
}

const openNodeDrainSessionInjectable = getInjectable({
  id: "open-node-drain-session",
  instantiate: (di) => {
    const createKubectl = di.inject(createKubectlInjectable);
    const resolveKubeTools = di.inject(resolveKubeToolsInjectable);
    const drainAnnotation = di.inject(drainAnnotationInjectable);
    const nodeDrains = di.inject(nodeDrainsInjectable);
    const shellSessionProcesses = di.inject(shellSessionProcessesInjectable);
    const logger = di.inject(loggerInjectionToken);
    const dependencies = {
      isMac: di.inject(isMacInjectable),
      isWindows: di.inject(isWindowsInjectable),
      logger,
      appName: di.inject(appNameInjectable),
      buildVersion: di.inject(buildVersionInitializable.stateToken),
      shellSessionEnvs: di.inject(shellSessionEnvsInjectable),
      shellSessionProcesses,
      computeUserShellEnvironment: di.inject(computeUserShellEnvironmentInjectable),
      getUserShell: di.inject(getUserShellInjectable),
      freelensProxyToken: di.inject(freelensProxyTokenInjectable).value,
      getHttpsProxy: di.inject(getHttpsProxyInjectable),
      spawnPty: di.inject(spawnPtyInjectable),
      emitAppEvent: di.inject(emitAppEventInjectable),
      stat: di.inject(statInjectable),
      nodeDrains,
    };

    return async ({ nodeDrain, ...args }: OpenNodeDrainSessionArgs) => {
      const signal = websocketClosedSignal(args.websocket);
      const terminalId = `${args.cluster.id}:${args.tabId}`;
      const closed = (stage: string) => closedDuring(signal, logger, terminalId, stage);
      const status = terminalStatusReporterFor(args.websocket);
      const { node } = nodeDrain;

      // A tab that reconnects to a running drain, as after a reload of the window, resumes it.
      if (!shellSessionProcesses.has(terminalId)) {
        if (nodeDrains.ended.has(terminalId) || nodeDrain.requestedAt < nodeDrains.startedAt) {
          status.info(`This drain of ${node} has ended. Drain the node again from its menu.`);

          return;
        }

        if (nodeDrains.running.has(nodeDrainKey(args.cluster.id, node))) {
          status.error(`${node} is already being drained in another tab.`);

          return;
        }

        const owner = await drainAnnotation.owner(args.cluster, node);

        if (closed("reading the node")) return;

        if (owner && owner !== di.inject(installationIdInitializable.stateToken)) {
          status.error(`${node} is already being drained by another installation of Freelens.`);

          return;
        }
      }

      const kubectl = createKubectl(args.cluster.version.get(), {
        clusterKubectlPath: args.cluster.preferences.kubectlPath,
      });

      status.info(`Preparing the drain of ${node} ...`);
      const { kubeconfigPath: proxyKubeconfigPath, cacheDirectoryPath: proxyCacheDirectoryPath } = await di
        .inject(kubeconfigManagerInjectable, args.cluster)
        .ensurePaths();

      if (closed("starting the cluster proxy")) return;

      const downloadStatus = kubectlStatusOptionsFor(kubectl.kubectlVersion, status);
      const kubeTools = await resolveKubeTools
        .forCluster(args.cluster, kubectl, downloadStatus)
        .finally(() => downloadStatus.done());

      if (closed("preparing kubectl")) return;

      if (!shellSessionProcesses.has(terminalId)) {
        try {
          await drainAnnotation.mark(args.cluster, node);
        } catch (error) {
          status.error(`Cannot mark ${node} as draining: ${messageOfError(error)}`);

          return;
        }

        // The mark is removed again when kubectl ends, and kubectl ends with the tab.
        if (closed("marking the node as draining")) {
          await drainAnnotation.unmark(args.cluster, node);

          return;
        }
      }

      try {
        await new NodeDrainShellSession(
          {
            ...dependencies,
            proxyKubeconfigPath,
            proxyCacheDirectoryPath,
            kubeTools,
            drainEnded: () => void drainAnnotation.unmark(args.cluster, node),
          },
          { ...args, kubectl, signal, nodeDrain },
        ).open();
      } finally {
        // kubectl did not start, as the tab closed or the shell failed, so nothing removes the mark.
        if (!nodeDrains.running.has(nodeDrainKey(args.cluster.id, node))) {
          await drainAnnotation.unmark(args.cluster, node);
        }
      }
    };
  },
});

export default openNodeDrainSessionInjectable;
