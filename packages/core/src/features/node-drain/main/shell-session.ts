/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ShellSession } from "../../../main/shell-session/shell-session";
import { nodeDrainArgs } from "../common/node-drain";
import { nodeDrainKey } from "./node-drains.injectable";

import type * as pty from "node-pty";

import type { ShellSessionArgs, ShellSessionDependencies } from "../../../main/shell-session/shell-session";
import type { NodeDrainTarget } from "../common/node-drain";
import type { NodeDrains } from "./node-drains.injectable";

export interface NodeDrainShellSessionDependencies extends ShellSessionDependencies {
  readonly nodeDrains: NodeDrains;
  /**
   * Removes the drain mark of the node once kubectl has ended, whatever the way it ended.
   */
  readonly drainEnded: () => void;
}

export class NodeDrainShellSession extends ShellSession {
  readonly ShellType = "node-drain-shell";
  protected readonly cwd = undefined;

  constructor(
    protected readonly dependencies: NodeDrainShellSessionDependencies,
    private readonly args: ShellSessionArgs & { nodeDrain: NodeDrainTarget },
  ) {
    super(dependencies, args);
  }

  private get key() {
    return nodeDrainKey(this.cluster?.id ?? "", this.args.nodeDrain.node);
  }

  async open() {
    if (!this.kubectl || !this.dependencies.proxyKubeconfigPath) throw new Error("A drain requires a cluster");
    const env = await this.getCachedShellEnv();

    if (this.closedDuring("resolving the drain environment")) return;

    await this.openShellProcess(
      this.dependencies.kubeTools.kubectlPath,
      ["--kubeconfig", this.dependencies.proxyKubeconfigPath, ...nodeDrainArgs(this.args.nodeDrain.node)],
      env,
    );
  }

  protected shellProcessStarted(shellProcess: pty.IPty): void {
    const { running, ended } = this.dependencies.nodeDrains;

    running.set(this.key, shellProcess);
    shellProcess.onExit(() => {
      if (running.get(this.key) === shellProcess) running.delete(this.key);
      ended.add(this.terminalId);
      this.dependencies.drainEnded();
    });
  }
}
