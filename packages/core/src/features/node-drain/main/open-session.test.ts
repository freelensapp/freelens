/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import baseBundledBinariesDirectoryInjectable from "../../../common/vars/base-bundled-binaries-dir.injectable";
import freelensProxyTokenInjectable from "../../../main/freelens-proxy/freelens-proxy-token.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import resolveKubeToolsInjectable from "../../../main/kube-tools/resolve-kube-tools.injectable";
import kubeconfigManagerInjectable from "../../../main/kubeconfig-manager/kubeconfig-manager.injectable";
import createKubectlInjectable from "../../../main/kubectl/create-kubectl.injectable";
import shellSessionProcessesInjectable from "../../../main/shell-session/processes.injectable";
import { installationIdStateInjectable } from "../../installation-id/main/init.injectable";
import { buildVersionStateInjectable } from "../../vars/build-version/main/init.injectable";
import drainAnnotationInjectable from "./drain-annotation.injectable";
import nodeDrainsInjectable, { nodeDrainKey } from "./node-drains.injectable";
import openNodeDrainSessionInjectable from "./open-session.injectable";
import { NodeDrainShellSession } from "./shell-session";

import type { DiContainer } from "@ogre-tools/injectable";
import type { IPty } from "node-pty";
import type WebSocket from "ws";

import type { KubeconfigManager } from "../../../main/kubeconfig-manager/kubeconfig-manager";
import type { Kubectl } from "../../../main/kubectl/kubectl";
import type { DrainAnnotation } from "./drain-annotation.injectable";

describe("opening a node drain terminal", () => {
  let di: DiContainer;
  let socket: WebSocket;
  let open: ReturnType<typeof vi.spyOn>;
  const tools = { kubectlPath: "/tools/kubectl", helmPath: "/tools/helm", pathPrefix: [], pathSuffix: [] };
  const resolveTools = vi.fn();
  const annotation = { owner: vi.fn(), mark: vi.fn(), unmark: vi.fn(), unmarkStale: vi.fn() };
  const cluster = new Cluster({ id: "test-cluster", contextName: "test", kubeConfigPath: "/test/config" });
  const terminalId = `${cluster.id}:drain-tab`;
  const key = nodeDrainKey(cluster.id, "worker");

  const openDrain = (requestedAt = Date.now()) =>
    di.inject(openNodeDrainSessionInjectable)({
      websocket: socket,
      cluster,
      tabId: "drain-tab",
      nodeDrain: { node: "worker", requestedAt },
    });
  const statusMessages = () => vi.mocked(socket.send).mock.calls.map(([message]) => String(message));
  const startKubectl = () =>
    open.mockImplementation(async () => {
      di.inject(nodeDrainsInjectable).running.set(key, {} as IPty);
    });

  beforeEach(() => {
    vi.resetAllMocks();
    di = getDiForUnitTesting();
    di.override(directoryForUserDataInjectable, () => "/test-user-data");
    di.override(baseBundledBinariesDirectoryInjectable, () => "/bundled-tools");
    di.override(buildVersionStateInjectable, () => "test-version");
    di.override(installationIdStateInjectable, () => "this-installation");
    di.override(freelensProxyTokenInjectable, () => ({ value: "test-token", matches: () => true }));
    di.override(
      kubeconfigManagerInjectable,
      () =>
        ({
          ensurePaths: async () => ({ kubeconfigPath: "/proxy/config", cacheDirectoryPath: "/proxy/cache" }),
        }) as unknown as KubeconfigManager,
    );
    di.override(
      createKubectlInjectable,
      () => () => ({ kubectlVersion: "1.36.0", getPath: async () => tools.kubectlPath }) as unknown as Kubectl,
    );
    di.override(resolveKubeToolsInjectable, () => ({
      forCluster: resolveTools,
      withoutCluster: () => tools,
      helmPath: () => tools.helmPath,
    }));
    di.override(drainAnnotationInjectable, () => annotation as DrainAnnotation);
    resolveTools.mockResolvedValue(tools);
    annotation.owner.mockResolvedValue(undefined);
    annotation.mark.mockResolvedValue(undefined);
    annotation.unmark.mockResolvedValue(undefined);
    socket = Object.assign(new EventEmitter(), { send: vi.fn(), readyState: 1, OPEN: 1 }) as unknown as WebSocket;
    open = vi.spyOn(NodeDrainShellSession.prototype, "open").mockResolvedValue();
  });

  afterEach(() => vi.restoreAllMocks());

  it("marks the node as draining before kubectl starts, and leaves the mark to the end of kubectl", async () => {
    startKubectl();

    await openDrain();

    expect(annotation.mark).toHaveBeenCalledWith(cluster, "worker");
    expect(annotation.mark.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0]);
    expect(resolveTools).toHaveBeenCalledOnce();
    expect(annotation.unmark).not.toHaveBeenCalled();
  });

  it("removes the mark again when kubectl does not start", async () => {
    await openDrain();

    expect(annotation.mark).toHaveBeenCalledOnce();
    expect(annotation.unmark).toHaveBeenCalledWith(cluster, "worker");
  });

  it("removes the mark again when the shell fails", async () => {
    open.mockRejectedValue(new Error("spawn failed"));

    await expect(openDrain()).rejects.toThrow("spawn failed");
    expect(annotation.unmark).toHaveBeenCalledWith(cluster, "worker");
  });

  it("does not start again the drain of a tab restored after a restart", async () => {
    await openDrain(0);

    expect(annotation.mark).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(statusMessages().join()).toContain("This drain of worker has ended.");
  });

  it("does not start again a drain that has ended in this run", async () => {
    di.inject(nodeDrainsInjectable).ended.add(terminalId);

    await openDrain();

    expect(annotation.mark).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("refuses a node another tab drains", async () => {
    di.inject(nodeDrainsInjectable).running.set(key, {} as IPty);

    await openDrain();

    expect(annotation.mark).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(statusMessages().join()).toContain("already being drained in another tab");
  });

  it("refuses a node another installation drains", async () => {
    annotation.owner.mockResolvedValue("another-installation");

    await openDrain();

    expect(annotation.mark).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(statusMessages().join()).toContain("by another installation of Freelens");
  });

  it("reconnects to a running drain without marking the node again", async () => {
    startKubectl();
    di.inject(shellSessionProcessesInjectable).set(terminalId, {} as IPty);

    await openDrain(0);

    expect(annotation.owner).not.toHaveBeenCalled();
    expect(annotation.mark).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledOnce();
  });

  it("does not start kubectl when the node cannot be marked", async () => {
    annotation.mark.mockRejectedValue(new Error("nodes is forbidden"));

    await openDrain();

    expect(open).not.toHaveBeenCalled();
    expect(statusMessages().join()).toContain("Cannot mark worker as draining: nodes is forbidden");
  });
});
