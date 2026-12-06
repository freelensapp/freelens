/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getAzurePrometheusResourceForUrl } from "@freelensapp/prometheus";
import { getInjectable } from "@ogre-tools/injectable";
import execFileInjectable from "../../common/fs/exec-file.injectable";
import loadConfigFromFileInjectable from "../../common/kube-helpers/load-config-from-file.injectable";
import isWindowsInjectable from "../../common/vars/is-windows.injectable";
import httpsProxyConfigurationInjectable from "../../features/user-preferences/common/https-proxy.injectable";
import {
  buildAzCliEnv,
  buildKubeloginArgsForResource,
  canReuseKubeloginForAzurePrometheus,
  extractKubeloginFlag,
  formatExecFailure,
  getEnvCaseInsensitive,
  isKubeloginCommand,
  isValidAzureTenantId,
  mergeKubeloginEnv,
  parseAzCliAccessToken,
  parseKubeloginExecCredential,
} from "./azure-prometheus-token";

import type { Cluster } from "../../common/cluster/cluster";
import type { ClusterId } from "../../common/cluster-types";
import type { AzureAccessToken, KubeconfigExecConfig } from "./azure-prometheus-token";

export interface AzurePrometheusTokenProvider {
  getToken(cluster: Cluster, directUrl: string): Promise<string>;
  /**
   * Compare-and-refresh after an HTTP 401: returns an already-refreshed token if another
   * concurrent request beat this one, and respects active failure backoff.
   */
  refreshToken(cluster: Cluster, directUrl: string, rejectedToken: string): Promise<string>;
  clearCluster(clusterId: ClusterId): void;
}

interface CachedTokenEntry extends AzureAccessToken {
  readonly fingerprint: string;
  readonly refreshAtMs: number;
}

interface FailureBackoff {
  readonly fingerprint: string;
  readonly retryAfterMs: number;
  readonly error: Error;
}

const tokenRefreshSkewMs = 60 * 1000;
const minTokenCacheFloorMs = 30 * 1000;
const tokenExecTimeoutMs = 60 * 1000;
const failureCooldownMs = 60 * 1000;

const isCommandNotFoundError = (error: { code?: unknown } | undefined): boolean => error?.code === "ENOENT";

const createAuthError = (message: string, cause?: unknown): Error =>
  Object.assign(new Error(message, cause ? { cause } : undefined), { statusCode: 401, error: message });

const resolveWindowsCmdExe = (): string => {
  const comSpec = getEnvCaseInsensitive(process.env, "ComSpec")?.trim();

  if (comSpec) {
    return comSpec;
  }

  const systemRoot = getEnvCaseInsensitive(process.env, "SystemRoot")?.trim() || "C:\\Windows";

  return path.join(systemRoot, "System32", "cmd.exe");
};

const azurePrometheusTokenProviderInjectable = getInjectable({
  id: "azure-prometheus-token-provider",

  instantiate: (di): AzurePrometheusTokenProvider => {
    const execFile = di.inject(execFileInjectable);
    const loadConfigFromFile = di.inject(loadConfigFromFileInjectable);
    const logger = di.inject(loggerInjectionToken);
    const isWindows = di.inject(isWindowsInjectable);
    const httpsProxyConfiguration = di.inject(httpsProxyConfigurationInjectable);

    const tokenCache = new Map<ClusterId, CachedTokenEntry>();
    const inFlight = new Map<string, Promise<string>>();
    const failureBackoffs = new Map<ClusterId, FailureBackoff>();

    const effectiveProxyFor = (cluster: Cluster): string | undefined =>
      cluster.preferences.httpsProxy?.trim() || httpsProxyConfiguration.get()?.trim() || undefined;

    const fingerprintFor = (cluster: Cluster, directUrl: string): string =>
      JSON.stringify([
        directUrl.trim().replace(/\/+$/, "").toLowerCase(),
        cluster.kubeConfigPath.get(),
        cluster.contextName.get(),
        effectiveProxyFor(cluster) ?? "",
      ]);

    const readKubeconfigExec = async (cluster: Cluster): Promise<KubeconfigExecConfig | undefined> => {
      try {
        const { config } = await loadConfigFromFile(cluster.kubeConfigPath.get());
        const context = config.getContextObject(cluster.contextName.get());

        if (!context?.user) {
          return undefined;
        }

        const user = config.getUser(context.user);

        return user?.exec as KubeconfigExecConfig | undefined;
      } catch (error) {
        logger.debug(
          `[AZURE-PROMETHEUS-AUTH]: failed to read kubeconfig for clusterId=${cluster.id}, falling back to Azure CLI: ${error}`,
        );

        return undefined;
      }
    };

    const requestTokenWithAzCli = async (
      resource: string,
      env: NodeJS.ProcessEnv,
      tenantId?: string,
    ): Promise<AzureAccessToken> => {
      const azArgs = ["account", "get-access-token", "--resource", resource, "--output", "json"];

      if (isValidAzureTenantId(tenantId)) {
        azArgs.push("--tenant", tenantId.trim());
      }

      const result = isWindows
        ? await execFile(resolveWindowsCmdExe(), ["/d", "/s", "/c", "az", ...azArgs], {
            env,
            timeout: tokenExecTimeoutMs,
          })
        : await execFile("az", azArgs, {
            env,
            timeout: tokenExecTimeoutMs,
          });

      if (!result.callWasSuccessful) {
        throw createAuthError(formatExecFailure("Azure CLI", result.error));
      }

      return parseAzCliAccessToken(result.response);
    };

    const acquireToken = async (cluster: Cluster, directUrl: string): Promise<AzureAccessToken> => {
      const execConfig = await readKubeconfigExec(cluster);
      const isKubelogin = isKubeloginCommand(execConfig?.command);
      const execArgs = isKubelogin ? (execConfig?.args ?? []) : [];
      const effectiveProxy = effectiveProxyFor(cluster);

      if (isKubelogin && execConfig?.command) {
        const kubeloginEnv = mergeKubeloginEnv(process.env, execConfig.env, effectiveProxy);
        const azureEnvironment = extractKubeloginFlag(execArgs, "--environment", "-e");
        const resource = getAzurePrometheusResourceForUrl(directUrl, azureEnvironment);

        if (canReuseKubeloginForAzurePrometheus(execArgs, kubeloginEnv)) {
          const rewrittenArgs = buildKubeloginArgsForResource(execArgs, resource);

          if (rewrittenArgs) {
            const result = await execFile(execConfig.command, rewrittenArgs, {
              env: kubeloginEnv,
              timeout: tokenExecTimeoutMs,
            });

            if (result.callWasSuccessful) {
              return parseKubeloginExecCredential(result.response);
            }

            if (!isCommandNotFoundError(result.error)) {
              throw createAuthError(formatExecFailure("kubelogin", result.error));
            }

            logger.debug(
              `[AZURE-PROMETHEUS-AUTH]: kubelogin executable not found for clusterId=${cluster.id}, falling back to Azure CLI`,
            );
          }
        }

        const useAzureRmEnv = execArgs.includes("--use-azurerm-env-vars");
        const rawTenantId =
          extractKubeloginFlag(execArgs, "--tenant-id", "-t") ||
          (useAzureRmEnv ? getEnvCaseInsensitive(kubeloginEnv, "ARM_TENANT_ID") : undefined) ||
          getEnvCaseInsensitive(kubeloginEnv, "AZURE_TENANT_ID");

        return requestTokenWithAzCli(resource, buildAzCliEnv(process.env, execConfig.env, effectiveProxy), rawTenantId);
      }

      const azEnv = buildAzCliEnv(process.env, undefined, effectiveProxy);
      const resource = getAzurePrometheusResourceForUrl(directUrl);
      const rawTenantId = getEnvCaseInsensitive(process.env, "AZURE_TENANT_ID");

      return requestTokenWithAzCli(resource, azEnv, rawTenantId);
    };

    const startAcquisition = (cluster: Cluster, directUrl: string, fingerprint: string): Promise<string> => {
      const flightKey = `${cluster.id}:${fingerprint}`;
      const pending = inFlight.get(flightKey);

      if (pending) {
        return pending;
      }

      const fetchPromise = (async () => {
        try {
          const acquired = await acquireToken(cluster, directUrl);
          const now = Date.now();
          const refreshAtMs = Math.min(
            acquired.expiresAtMs,
            Math.max(now + minTokenCacheFloorMs, acquired.expiresAtMs - tokenRefreshSkewMs),
          );

          tokenCache.set(cluster.id, { ...acquired, fingerprint, refreshAtMs });
          failureBackoffs.delete(cluster.id);

          return acquired.token;
        } catch (error) {
          const authError =
            error instanceof Error && "statusCode" in error
              ? error
              : createAuthError(error instanceof Error ? error.message : String(error));

          failureBackoffs.set(cluster.id, {
            fingerprint,
            retryAfterMs: Date.now() + failureCooldownMs,
            error: authError,
          });
          throw authError;
        } finally {
          inFlight.delete(flightKey);
        }
      })();

      inFlight.set(flightKey, fetchPromise);

      return fetchPromise;
    };

    const clearCluster: AzurePrometheusTokenProvider["clearCluster"] = (clusterId) => {
      tokenCache.delete(clusterId);
      failureBackoffs.delete(clusterId);
    };

    const getToken: AzurePrometheusTokenProvider["getToken"] = async (cluster, directUrl) => {
      const fingerprint = fingerprintFor(cluster, directUrl);
      const now = Date.now();
      const cached = tokenCache.get(cluster.id);

      if (cached && cached.fingerprint === fingerprint && now < cached.refreshAtMs) {
        return cached.token;
      }

      const backoff = failureBackoffs.get(cluster.id);

      if (backoff && backoff.fingerprint === fingerprint && now < backoff.retryAfterMs) {
        throw backoff.error;
      }

      return startAcquisition(cluster, directUrl, fingerprint);
    };

    const refreshToken: AzurePrometheusTokenProvider["refreshToken"] = async (cluster, directUrl, rejectedToken) => {
      const fingerprint = fingerprintFor(cluster, directUrl);
      const now = Date.now();
      const cached = tokenCache.get(cluster.id);

      // If another concurrent request already refreshed to a different valid token, reuse it.
      if (cached && cached.fingerprint === fingerprint && cached.token !== rejectedToken && now < cached.refreshAtMs) {
        return cached.token;
      }

      // Respect active failure backoff so staggered 401s do not repeatedly spawn CLI processes.
      const backoff = failureBackoffs.get(cluster.id);

      if (backoff && backoff.fingerprint === fingerprint && now < backoff.retryAfterMs) {
        throw backoff.error;
      }

      if (cached && cached.token === rejectedToken) {
        tokenCache.delete(cluster.id);
      }

      return startAcquisition(cluster, directUrl, fingerprint);
    };

    return {
      getToken,
      refreshToken,
      clearCluster,
    };
  },
});

export default azurePrometheusTokenProviderInjectable;
