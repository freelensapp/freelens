/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import { WebSocketCloseEvent } from "../../../main/shell-session/shell-session";
import { websocketClosedSignal } from "../../../main/shell-session/websocket-closed";
import { nodeDrainKey } from "./node-drains.injectable";
import { NodeDrainShellSession } from "./shell-session";

import type { IPty } from "node-pty";
import type WebSocket from "ws";

import type { Kubectl } from "../../../main/kubectl/kubectl";
import type { NodeDrains } from "./node-drains.injectable";
import type { NodeDrainShellSessionDependencies } from "./shell-session";

describe("the node drain terminal", () => {
  const cluster = new Cluster({ id: "test-cluster", contextName: "test", kubeConfigPath: "/test/config" });

  const setup = () => {
    const socket = Object.assign(new EventEmitter(), { send: vi.fn() });
    const exitListeners: ((event: { exitCode: number }) => void)[] = [];
    const process = {
      pid: 1,
      onData: vi.fn(),
      onExit: vi.fn((listener: (event: { exitCode: number }) => void) => {
        exitListeners.push(listener);
      }),
      kill: vi.fn(),
    };
    const spawnPty = vi.fn(() => process as unknown as IPty);
    const nodeDrains: NodeDrains = { running: new Map(), ended: new Set(), startedAt: 0 };
    const drainEnded = vi.fn();
    const dependencies: NodeDrainShellSessionDependencies = {
      isWindows: false,
      isMac: false,
      getUserShell: () => "sh",
      kubeTools: { kubectlPath: "/tools/kubectl", helmPath: "/tools/helm", pathPrefix: [], pathSuffix: [] },
      freelensProxyToken: "test-proxy-token",
      appName: "Freelens",
      buildVersion: "test",
      proxyKubeconfigPath: "/proxy/config",
      proxyCacheDirectoryPath: "/proxy/cache",
      logger: { info: vi.fn(), warn: vi.fn() } as unknown as NodeDrainShellSessionDependencies["logger"],
      getHttpsProxy: () => undefined,
      shellSessionEnvs: new Map(),
      shellSessionProcesses: new Map(),
      computeUserShellEnvironment: vi.fn(async () => ({ shell: "sh", environment: { PATH: "/usr/bin" } })),
      spawnPty,
      emitAppEvent: vi.fn(),
      stat: vi.fn(),
      nodeDrains,
      drainEnded,
    };
    const session = new NodeDrainShellSession(dependencies, {
      websocket: socket as unknown as WebSocket,
      signal: websocketClosedSignal(socket as unknown as WebSocket),
      cluster,
      tabId: "drain-tab",
      nodeDrain: { node: "worker", requestedAt: 1 },
      kubectl: { getPath: async () => "/tools/kubectl" } as Kubectl,
    });

    return {
      session,
      socket,
      process,
      spawnPty,
      nodeDrains,
      drainEnded,
      exit: (code: number) => exitListeners.forEach((listener) => listener({ exitCode: code })),
    };
  };

  it("runs kubectl drain through the proxy, with the flags the node menu has always used", async () => {
    const { session, spawnPty } = setup();

    await session.open();

    expect(spawnPty).toHaveBeenCalledWith(
      "/tools/kubectl",
      ["--kubeconfig", "/proxy/config", "drain", "worker", "--delete-emptydir-data", "--ignore-daemonsets", "--force"],
      expect.objectContaining({
        env: expect.objectContaining({ FREELENS_PROXY_TOKEN: "test-proxy-token", KUBECACHEDIR: "/proxy/cache" }),
      }),
    );
  });

  it.each([0, 1])("ends the drain when kubectl exits with %d", async (code) => {
    const { session, nodeDrains, drainEnded, exit } = setup();

    await session.open();
    expect(nodeDrains.running.has(nodeDrainKey(cluster.id, "worker"))).toBe(true);

    exit(code);

    expect(nodeDrains.running.size).toBe(0);
    expect(nodeDrains.ended.has(`${cluster.id}:drain-tab`)).toBe(true);
    expect(drainEnded).toHaveBeenCalledOnce();
  });

  it("stops kubectl when the tab closes", async () => {
    const { session, socket, process } = setup();

    await session.open();
    socket.emit("close", WebSocketCloseEvent.NormalClosure);

    expect(process.kill).toHaveBeenCalledOnce();
  });
});
