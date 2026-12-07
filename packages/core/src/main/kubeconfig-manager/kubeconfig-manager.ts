/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { dumpConfigYaml } from "../../common/kube-helpers";
import { legacyExecCredentialApiVersion } from "./get-exec-credential-api-version.injectable";

import type { Logger } from "@freelensapp/logger";
import type { PartialDeep } from "@freelensapp/type-fest";

import type { SelfSignedCert } from "../../common/certificate/certificate";
import type { Cluster } from "../../common/cluster/cluster";
import type { LoadKubeconfig } from "../../common/cluster/load-kubeconfig.injectable";
import type { EnsureDirectory } from "../../common/fs/ensure-dir.injectable";
import type { PathExists } from "../../common/fs/path-exists.injectable";
import type { RemovePath } from "../../common/fs/remove.injectable";
import type { WriteFile } from "../../common/fs/write-file.injectable";
import type { KubeConfigData } from "../../common/kube-config";
import type { GetDirnameOfPath } from "../../common/path/get-dirname.injectable";
import type { JoinPaths } from "../../common/path/join-paths.injectable";
import type { FreelensK8sProxyManager } from "../cluster/freelens-k8s-proxy-manager.injectable";
import type { ExecCredentialApiVersion } from "./get-exec-credential-api-version.injectable";

interface KubeconfigManagerDependencies {
  /**
   * The per-user data directory, where the proxy kubeconfig lives: a location
   * other users cannot reach, rather than a shared temp directory.
   */
  readonly directoryForUserData: string;
  readonly logger: Logger;
  readonly certificate: SelfSignedCert;
  readonly freelensK8sProxyManager: FreelensK8sProxyManager;
  readonly freelensProxyClusterUrl: string;
  /** The `command` of the credential plugin, a path or a name found on `PATH`. */
  readonly freelensK8sProxyCredentialCommand: string;
  joinPaths: JoinPaths;
  getDirnameOfPath: GetDirnameOfPath;
  pathExists: PathExists;
  removePath: RemovePath;
  writeFile: WriteFile;
  ensureDirectory: EnsureDirectory;
  loadKubeconfig: LoadKubeconfig;
  /** The exec credential API version the clients of this cluster can parse. */
  getExecCredentialApiVersion: () => Promise<ExecCredentialApiVersion>;
}

/**
 * What a process run against the cluster's proxy needs: the kubeconfig, and
 * the directory kubectl and helm keep their discovery and HTTP cache in.
 *
 * The proxy listens on a different port after every start, and kubectl and
 * helm name their cache after the API host, so the default `~/.kube/cache`
 * would collect a directory per session that nothing reads again. Pass the
 * cache directory as `KUBECACHEDIR` to every such process, and to kubectl also
 * as `--cache-dir`, which the older versions that ignore the variable read.
 */
export interface ProxyKubeconfigPaths {
  readonly kubeconfigPath: string;
  readonly cacheDirectoryPath: string;
}

export class KubeconfigManager {
  /**
   * The path to the temp config file
   *
   * - if `string` then path
   * - if `null` then not yet created or was cleared
   */
  protected tempFilePath: string | null = null;

  /**
   * The exec credential API version the file at {@link tempFilePath} was
   * written with, so that a client the cluster switches to gets a file it can
   * parse.
   */
  protected tempFileExecCredentialApiVersion: ExecCredentialApiVersion | null = null;

  /**
   * The check, and the write it may need, that callers arriving while it runs
   * share, so that the file is written once rather than once per caller.
   */
  protected pendingKubeconfigPath: Promise<string> | null = null;

  constructor(
    private readonly dependencies: KubeconfigManagerDependencies,
    private readonly cluster: Cluster,
  ) {}

  /**
   *
   * @returns The path to the temporary kubeconfig
   */
  async ensurePath(): Promise<string> {
    return (await this.ensurePaths()).kubeconfigPath;
  }

  /**
   *
   * @returns The paths to the temporary kubeconfig and to its cache directory
   */
  async ensurePaths(): Promise<ProxyKubeconfigPaths> {
    this.pendingKubeconfigPath ??= this.ensureKubeconfigPath().finally(() => {
      this.pendingKubeconfigPath = null;
    });

    return { kubeconfigPath: await this.pendingKubeconfigPath, cacheDirectoryPath: this.cacheDirectoryPath };
  }

  protected async ensureKubeconfigPath(): Promise<string> {
    // Awaited only where it is needed, after the checks that need no client.
    const execCredentialApiVersion = this.dependencies.getExecCredentialApiVersion();

    return this.tempFilePath === null ||
      !(await this.dependencies.pathExists(this.tempFilePath)) ||
      this.tempFileExecCredentialApiVersion !== (await execCredentialApiVersion)
      ? this.ensureFile(execCredentialApiVersion)
      : this.tempFilePath;
  }

  /**
   * Deletes the temporary kubeconfig file and its cache directory.
   *
   * The removal is best-effort and never throws. Both live in the temp
   * directory and hold nothing secret, while a file still open in another
   * process (a terminal, a port-forward, an antivirus scanner) cannot be
   * deleted on Windows. A disconnect must neither fail nor wait because of it.
   */
  async clear(): Promise<void> {
    if (!this.tempFilePath) {
      return;
    }

    const kubeconfigPath = this.tempFilePath;
    const { cacheDirectoryPath } = this;

    this.tempFilePath = null;
    this.tempFileExecCredentialApiVersion = null;
    this.dependencies.logger.info(
      `[KUBECONFIG-MANAGER]: Deleting temporary kubeconfig: ${kubeconfigPath} and its cache: ${cacheDirectoryPath}`,
    );

    await Promise.all([this.removeBestEffort(kubeconfigPath), this.removeBestEffort(cacheDirectoryPath)]);
  }

  /** The per-user directory the proxy kubeconfig and its cache live in. */
  protected get directoryForProxyKubeconfig(): string {
    return this.dependencies.joinPaths(this.dependencies.directoryForUserData, "proxy-kubeconfigs");
  }

  protected get cacheDirectoryPath(): string {
    return this.dependencies.joinPaths(this.directoryForProxyKubeconfig, `kubecache-${this.cluster.id}`);
  }

  protected async removeBestEffort(path: string): Promise<void> {
    try {
      await this.dependencies.removePath(path);
    } catch (error) {
      this.dependencies.logger.warn(`[KUBECONFIG-MANAGER]: Could not delete ${path}, leaving it in place: ${error}`);
    }
  }

  protected async ensureFile(execCredentialApiVersion: Promise<ExecCredentialApiVersion>) {
    try {
      await this.dependencies.freelensK8sProxyManager.ensureRunning();

      // The directory exists before the kubeconfig is written into it, and is
      // created private so other users cannot reach the files in it.
      await this.dependencies.ensureDirectory(this.directoryForProxyKubeconfig, { mode: 0o700 });

      const { kubeconfigPath, writtenExecCredentialApiVersion } =
        await this.createProxyKubeconfig(execCredentialApiVersion);

      await this.dependencies.ensureDirectory(this.cacheDirectoryPath);

      this.tempFileExecCredentialApiVersion = writtenExecCredentialApiVersion;

      return (this.tempFilePath = kubeconfigPath);
    } catch (error) {
      throw new Error(`Failed to create temp kubeconfig for freelens-proxy: ${error}`);
    }
  }

  /**
   * Creates new "temporary" kubeconfig that points to the freelens-proxy.
   * This way any user of the config does not need to know anything about the auth etc. details.
   */
  protected async createProxyKubeconfig(
    pendingExecCredentialApiVersion: Promise<ExecCredentialApiVersion>,
  ): Promise<{ kubeconfigPath: string; writtenExecCredentialApiVersion: ExecCredentialApiVersion }> {
    const {
      id,
      preferences: { defaultNamespace },
    } = this.cluster;
    const contextName = this.cluster.contextName.get();
    const tempFile = this.dependencies.joinPaths(this.directoryForProxyKubeconfig, `kubeconfig-${id}`);
    const kubeConfig = await this.dependencies.loadKubeconfig();
    const execCredentialApiVersion = await pendingExecCredentialApiVersion;

    // A client older than Kubernetes 1.22 does not tell the plugin which
    // version it expects, and the plugin would answer with `v1`, which such a
    // client rejects. A client that does set the variable appends its own
    // value after this one, and the last one wins.
    const execInfoEnvironment =
      execCredentialApiVersion === legacyExecCredentialApiVersion
        ? {
            env: [
              {
                name: "KUBERNETES_EXEC_INFO",
                value: JSON.stringify({ apiVersion: execCredentialApiVersion, kind: "ExecCredential", spec: {} }),
              },
            ],
          }
        : {};
    const proxyConfig: PartialDeep<KubeConfigData> = {
      currentContext: contextName,
      clusters: [
        {
          name: contextName,
          server: this.dependencies.freelensProxyClusterUrl,
          skipTLSVerify: false,
          caData: Buffer.from(this.dependencies.certificate.cert).toString("base64"),
        },
      ],
      // The token is not in the file: the credential plugin of
      // freelens-k8s-proxy reads it from FREELENS_PROXY_TOKEN, which Freelens
      // sets in the environment of every tool it runs against the proxy. A
      // request without it gets 403.
      users: [
        {
          name: "proxy",
          exec: {
            apiVersion: execCredentialApiVersion,
            command: this.dependencies.freelensK8sProxyCredentialCommand,
            args: ["credential"],
            ...execInfoEnvironment,
            interactiveMode: "Never",
          },
        },
      ],
      contexts: [
        {
          user: "proxy",
          name: contextName,
          cluster: contextName,
          namespace: defaultNamespace || kubeConfig.getContextObject(contextName)?.namespace,
        },
      ],
    };
    // write
    const configYaml = dumpConfigYaml(proxyConfig);

    await this.dependencies.writeFile(tempFile, configYaml, { mode: 0o600 });
    // Only the path is logged, not the kubeconfig itself, which goes into
    // main.log that users attach to bug reports.
    this.dependencies.logger.debug(`[KUBECONFIG-MANAGER]: Created temp kubeconfig "${contextName}" at "${tempFile}"`);

    if (execCredentialApiVersion === legacyExecCredentialApiVersion) {
      this.dependencies.logger.info(
        `[KUBECONFIG-MANAGER]: a client of cluster ${id} is older than Kubernetes 1.22, so its proxy kubeconfig ` +
          `uses ${execCredentialApiVersion}`,
      );
    }

    return { kubeconfigPath: tempFile, writtenExecCredentialApiVersion: execCredentialApiVersion };
  }
}
