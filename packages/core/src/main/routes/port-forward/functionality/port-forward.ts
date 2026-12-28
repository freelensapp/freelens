/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { spawn } from "node:child_process";
import * as tcpPortUsed from "tcp-port-used";
import type { ChildProcessWithoutNullStreams } from "node:child_process";

import type { Logger } from "@freelensapp/logger";

import type { EndedPortForward } from "../../../../common/port-forward/port-forward-ended-channel";
import type { WithFreelensProxyCredentialEnv } from "../../../freelens-proxy/with-freelens-proxy-credential-env.injectable";
import type { ProxyKubeconfigPaths } from "../../../kubeconfig-manager/kubeconfig-manager";
import type { GetPortFromStream } from "../../../utils/get-port-from-stream.injectable";

const internalPortRegex = /^forwarding from (?<address>.+) ->/i;

export interface PortForwardArgs {
  clusterId: string;
  kind: string;
  namespace: string;
  name: string;
  port: number;
  forwardPort: number;
  address?: string;
}

export interface PortForwardDependencies {
  readonly logger: Logger;
  /** The bundled kubectl, which port forwarding always runs. */
  getKubectlBinPath: () => Promise<string>;
  getPortFromStream: GetPortFromStream;
  withFreelensProxyCredentialEnv: WithFreelensProxyCredentialEnv;
  /** Tells the frames that a port-forward has ended, and that nobody stopped it. */
  emitPortForwardEnded: (portForward: EndedPortForward) => void;
}

export class PortForward {
  public static portForwards: PortForward[] = [];

  static getPortforward(forward: PortForwardArgs) {
    return PortForward.portForwards.find(
      (pf) =>
        pf.clusterId == forward.clusterId &&
        pf.kind == forward.kind &&
        pf.name == forward.name &&
        pf.namespace == forward.namespace &&
        pf.port == forward.port,
    );
  }

  public process?: ChildProcessWithoutNullStreams;
  public clusterId: string;
  public kind: string;
  public namespace: string;
  public name: string;
  public port: number;
  public forwardPort: number;
  public address: string;

  private isStarted = false;
  private isStopping = false;

  constructor(
    private dependencies: PortForwardDependencies,
    public proxyKubeconfig: ProxyKubeconfigPaths,
    args: PortForwardArgs,
  ) {
    this.clusterId = args.clusterId;
    this.kind = args.kind;
    this.namespace = args.namespace;
    this.name = args.name;
    this.port = args.port;
    this.forwardPort = args.forwardPort;
    this.address = args.address?.replace(/\s+/g, "") ?? "localhost";
  }

  public async start() {
    const kubectlBin = await this.dependencies.getKubectlBinPath();
    const { kubeconfigPath, cacheDirectoryPath } = this.proxyKubeconfig;
    const commandArgs = [
      "--kubeconfig",
      kubeconfigPath,
      "--cache-dir",
      cacheDirectoryPath,
      "port-forward",
      "--address",
      this.address,
      "-n",
      this.namespace,
      `${this.kind}/${this.name}`,
      `${this.forwardPort ?? ""}:${this.port}`,
    ];

    this.process = spawn(kubectlBin, commandArgs, {
      env: this.dependencies.withFreelensProxyCredentialEnv({ ...process.env, KUBECACHEDIR: cacheDirectoryPath }),
    });
    PortForward.portForwards.push(this);
    this.process.on("exit", () => {
      const index = PortForward.portForwards.indexOf(this);

      if (index > -1) {
        PortForward.portForwards.splice(index, 1);
      }

      // kubectl exits by itself when it loses the connection, which it notices at the first request after the Pod
      // is gone. A port-forward that fails to start is in the answer to the request that started it.
      if (this.isStarted && !this.isStopping) {
        const { clusterId, kind, namespace, name, port } = this;

        this.dependencies.emitPortForwardEnded({ clusterId, kind, namespace, name, port });
      }
    });

    this.process.stderr.on("data", (data) => {
      this.dependencies.logger.debug(`[PORT-FORWARD-ROUTE]: kubectl port-forward process stderr: ${data}`);
    });

    const internalPort = await this.dependencies.getPortFromStream(this.process.stdout, {
      lineRegex: internalPortRegex,
    });

    try {
      await tcpPortUsed.waitUntilUsedOnHost({
        host: this.address.split(",")[0],
        port: internalPort,
        retryTimeMs: 500,
        timeOutMs: 15000,
      });

      // make sure this.forwardPort is set to the actual port used (if it was 0 then an available port is found by 'kubectl port-forward')
      this.forwardPort = internalPort;
      this.isStarted = true;

      return true;
    } catch (error) {
      this.process.kill();

      return false;
    }
  }

  /**
   * Stops the kubectl process and resolves once it has exited. The operating
   * system closes the listening socket of a process when the process ends, so
   * the local port is free by then.
   *
   * @throws if the process has not exited within `timeoutMs`
   */
  public async stop(timeoutMs = 1000) {
    const child = this.process;

    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return;
    }

    let onExit!: () => void;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const exited = new Promise<void>((resolve) => {
      onExit = resolve;
      child.once("exit", onExit);
    });
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`kubectl port-forward did not exit within ${timeoutMs}ms`)), timeoutMs);
    });

    this.isStopping = true;
    child.kill();

    try {
      await Promise.race([exited, timedOut]);
    } finally {
      this.isStopping = false;
      clearTimeout(timer);
      child.off("exit", onExit);
    }
  }
}
