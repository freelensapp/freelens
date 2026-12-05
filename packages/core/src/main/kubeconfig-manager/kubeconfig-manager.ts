/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import * as verkit from "verkit";
import { dumpConfigYaml } from "../../common/kube-helpers";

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

/**
 * `client.authentication.k8s.io/v1` arrived in Kubernetes 1.22. Clients of an
 * older cluster understand only `v1beta1`, while every client that understands
 * `v1` also accepts `v1beta1`, which is why the choice is made per cluster
 * version rather than by the version of the tool that happens to read the file.
 */
type ExecCredentialApiVersion = "client.authentication.k8s.io/v1" | "client.authentication.k8s.io/v1beta1";

const modernExecCredentialApiVersion: ExecCredentialApiVersion = "client.authentication.k8s.io/v1";
const legacyExecCredentialApiVersion: ExecCredentialApiVersion = "client.authentication.k8s.io/v1beta1";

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
   * written with, so a cluster whose detected version changes the answer gets
   * a new file.
   */
  protected tempFileExecCredentialApiVersion: ExecCredentialApiVersion | null = null;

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
    const execCredentialApiVersion = this.execCredentialApiVersion;

    const kubeconfigPath =
      this.tempFilePath === null ||
      this.tempFileExecCredentialApiVersion !== execCredentialApiVersion ||
      !(await this.dependencies.pathExists(this.tempFilePath))
        ? await this.ensureFile(execCredentialApiVersion)
        : this.tempFilePath;

    return { kubeconfigPath, cacheDirectoryPath: this.cacheDirectoryPath };
  }

  /**
   * The exec credential API version clients of this cluster can parse.
   *
   * The detected version is `"unknown"` until the first connection has
   * finished, and the file is written during that connection. An unknown
   * version therefore gets `v1beta1`, which is what clients old enough to lack
   * `v1` understand and what current clients still accept; once the version is
   * known and modern, the next {@link ensurePaths} rewrites the file with `v1`.
   */
  protected get execCredentialApiVersion(): ExecCredentialApiVersion {
    try {
      const version = verkit.parse(this.cluster.version.get());

      return version.major === 1 && version.minor < 22
        ? legacyExecCredentialApiVersion
        : modernExecCredentialApiVersion;
    } catch {
      return legacyExecCredentialApiVersion;
    }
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

  protected async ensureFile(execCredentialApiVersion: ExecCredentialApiVersion) {
    try {
      await this.dependencies.freelensK8sProxyManager.ensureRunning();

      // The directory exists before the kubeconfig is written into it, and is
      // created private so other users cannot reach the files in it.
      await this.dependencies.ensureDirectory(this.directoryForProxyKubeconfig, { mode: 0o700 });

      const kubeconfigPath = await this.createProxyKubeconfig(execCredentialApiVersion);

      await this.dependencies.ensureDirectory(this.cacheDirectoryPath);

      this.tempFileExecCredentialApiVersion = execCredentialApiVersion;

      return (this.tempFilePath = kubeconfigPath);
    } catch (error) {
      throw new Error(`Failed to create temp kubeconfig for freelens-proxy: ${error}`);
    }
  }

  /**
   * Creates new "temporary" kubeconfig that points to the freelens-proxy.
   * This way any user of the config does not need to know anything about the auth etc. details.
   */
  protected async createProxyKubeconfig(execCredentialApiVersion: ExecCredentialApiVersion): Promise<string> {
    const {
      id,
      preferences: { defaultNamespace },
    } = this.cluster;
    const contextName = this.cluster.contextName.get();
    const tempFile = this.dependencies.joinPaths(this.directoryForProxyKubeconfig, `kubeconfig-${id}`);
    const kubeConfig = await this.dependencies.loadKubeconfig();

    /**
     * kubectl before 1.22 does not set `KUBERNETES_EXEC_INFO` itself, so
     * `freelens-k8s-proxy credential` would answer with its default `v1` and
     * the old client would reject the answer. A kubeconfig `env` entry
     * supplies the variable; a client that does set it appends its own value
     * after this one, and the last value wins.
     */
    const execInfoEnvironment =
      execCredentialApiVersion === legacyExecCredentialApiVersion
        ? {
            env: [
              {
                name: "KUBERNETES_EXEC_INFO",
                value: JSON.stringify({
                  apiVersion: execCredentialApiVersion,
                  kind: "ExecCredential",
                  spec: {},
                }),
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

    return tempFile;
  }
}
