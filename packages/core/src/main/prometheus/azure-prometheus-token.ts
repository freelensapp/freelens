/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

export interface AzureAccessToken {
  readonly token: string;
  readonly expiresAtMs: number;
}

export interface KubeconfigExecEnvVar {
  name?: string;
  value?: string;
}

export interface KubeconfigExecConfig {
  command?: string;
  args?: string[];
  env?: KubeconfigExecEnvVar[] | null;
}

/**
 * Microsoft's first-party AKS AAD Client app ID emitted by `az aks get-credentials`.
 * It is pre-authorized only for the AKS API server, not for Azure Monitor Managed Prometheus.
 */
export const aksPublicClientId = "80faf920-1908-4b52-b5ef-a8e7bedfc67a";

const defaultTokenLifetimeMs = 30 * 60 * 1000;
const tenantGuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tenantDomainPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const valueFlagsToStrip = new Set(["--server-id", "--resource", "--pop-claims"]);
const booleanFlagsToStrip = new Set(["--pop-enabled", "--legacy"]);
const safeAzCliExecEnvKeys = new Set(["AZURE_CONFIG_DIR", "AZURE_TENANT_ID", "ARM_TENANT_ID"]);

/**
 * Validates that a tenant identifier is either a Microsoft Entra ID GUID or a DNS domain name,
 * preventing CLI flag injection and Windows shell metacharacter injection.
 */
export function isValidAzureTenantId(value: string | undefined): value is string {
  if (!value) {
    return false;
  }

  const trimmed = value.trim();

  return tenantGuidPattern.test(trimmed) || tenantDomainPattern.test(trimmed);
}

/**
 * Checks whether a kubeconfig exec command invokes `kubelogin` (with or without path or `.exe` suffix).
 */
export function isKubeloginCommand(command: string | undefined): boolean {
  if (!command) {
    return false;
  }

  const trimmed = command.trim();
  const baseName = trimmed.split(/[\\/]/).pop()?.toLowerCase() ?? "";

  return baseName === "kubelogin" || baseName === "kubelogin.exe";
}

/**
 * Case-insensitive environment variable lookup on a plain object (handles Windows `process.env` copies).
 */
export function getEnvCaseInsensitive(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const lower = key.toLowerCase();

  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower) {
      return v;
    }
  }

  return undefined;
}

/**
 * Extracts the last value of a `kubelogin` flag (long or short form, space-separated, `=`,
 * or attached short form like `-t<val>`), stopping at `--` and rejecting values starting with `-`.
 */
export function extractKubeloginFlag(
  execArgs: readonly string[],
  longFlag: string,
  shortFlag?: string,
): string | undefined {
  let found: string | undefined;

  for (let i = 0; i < execArgs.length; i += 1) {
    const arg = execArgs[i];

    if (arg === "--") {
      break;
    }

    if (arg === longFlag || (shortFlag && arg === shortFlag)) {
      const next = execArgs[i + 1];

      if (next && !next.startsWith("-")) {
        found = next;
        i += 1;
      }
    } else if (arg.startsWith(`${longFlag}=`)) {
      const val = arg.slice(longFlag.length + 1);

      if (val && !val.startsWith("-")) {
        found = val;
      }
    } else if (shortFlag && arg.startsWith(`${shortFlag}=`)) {
      const val = arg.slice(shortFlag.length + 1);

      if (val && !val.startsWith("-")) {
        found = val;
      }
    } else if (shortFlag && arg.startsWith(shortFlag) && arg.length > shortFlag.length) {
      const val = arg.slice(shortFlag.length);

      if (!val.startsWith("-")) {
        found = val;
      }
    }
  }

  return found;
}

/**
 * Returns whether a kubeconfig's `kubelogin` configuration can be reused directly to mint a token
 * for Azure Monitor Managed Prometheus.
 *
 * Returns `false` for:
 * - Default/unconverted AKS kubeconfigs using `devicecode` (prints prompt to hidden stderr and hangs),
 * - Kubeconfigs bound to the AKS first-party public client ID (`80faf920-1908-4b52-b5ef-a8e7bedfc67a`),
 *   which is not authorized for `https://prometheus.monitor.azure.com`.
 *
 * In those cases, falling back to `az account get-access-token` succeeds using the user's `az login` session.
 */
export function canReuseKubeloginForAzurePrometheus(execArgs: readonly string[], env: NodeJS.ProcessEnv = {}): boolean {
  if (!execArgs.includes("get-token")) {
    return false;
  }

  const loginMethod = (
    extractKubeloginFlag(execArgs, "--login", "-l") ??
    getEnvCaseInsensitive(env, "AAD_LOGIN_METHOD") ??
    "devicecode"
  )
    .trim()
    .toLowerCase();

  if (!loginMethod || loginMethod === "devicecode") {
    return false;
  }

  const clientId = (
    extractKubeloginFlag(execArgs, "--client-id") ??
    getEnvCaseInsensitive(env, "AAD_SERVICE_PRINCIPAL_CLIENT_ID") ??
    getEnvCaseInsensitive(env, "AZURE_CLIENT_ID") ??
    ""
  )
    .trim()
    .toLowerCase();

  if (clientId === aksPublicClientId) {
    return false;
  }

  return true;
}

/**
 * Rewrites kubeconfig `kubelogin get-token` arguments to request a standard bearer token
 * for the given Microsoft Entra ID resource audience (`--server-id`).
 *
 * Strips AKS-specific flags (`--server-id`, `--resource`, `--pop-enabled`, `--pop-claims`,
 * `--legacy`) that Azure Monitor rejects, and preserves positional arguments after `--`.
 */
export function buildKubeloginArgsForResource(execArgs: readonly string[], resource: string): string[] | undefined {
  if (!execArgs.includes("get-token")) {
    return undefined;
  }

  const rewritten: string[] = [];
  let restIndex = -1;

  for (let i = 0; i < execArgs.length; i += 1) {
    const arg = execArgs[i];

    if (arg === "--") {
      restIndex = i;
      break;
    }

    const eqIdx = arg.indexOf("=");
    const flagName = eqIdx === -1 ? arg : arg.slice(0, eqIdx);

    if (valueFlagsToStrip.has(flagName)) {
      if (eqIdx === -1 && i + 1 < execArgs.length && !execArgs[i + 1].startsWith("-")) {
        i += 1;
      }

      continue;
    }

    if (booleanFlagsToStrip.has(flagName)) {
      if (eqIdx === -1 && (execArgs[i + 1] === "true" || execArgs[i + 1] === "false")) {
        i += 1;
      }

      continue;
    }

    rewritten.push(arg);
  }

  rewritten.push("--server-id", resource);

  if (restIndex !== -1) {
    rewritten.push(...execArgs.slice(restIndex));
  }

  return rewritten;
}

/**
 * Parses Kubernetes `ExecCredential` JSON emitted by `kubelogin get-token`.
 */
export function parseKubeloginExecCredential(stdout: string, nowMs = Date.now()): AzureAccessToken {
  let parsed: unknown;

  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new Error("Failed to parse kubelogin ExecCredential output as JSON", { cause: error });
  }

  const status = (parsed as { status?: { token?: unknown; expirationTimestamp?: unknown } } | null)?.status;
  const token = typeof status?.token === "string" ? status.token.trim() : "";

  if (!token) {
    throw new Error("kubelogin ExecCredential output did not contain status.token");
  }

  const rawExpiration = typeof status?.expirationTimestamp === "string" ? Date.parse(status.expirationTimestamp) : NaN;
  const expiresAtMs = Number.isFinite(rawExpiration) ? rawExpiration : nowMs + defaultTokenLifetimeMs;

  return { token, expiresAtMs };
}

/**
 * Parses JSON output from `az account get-access-token --output json`.
 */
export function parseAzCliAccessToken(stdout: string, nowMs = Date.now()): AzureAccessToken {
  let parsed: unknown;

  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new Error("Failed to parse Azure CLI access token output as JSON", { cause: error });
  }

  const payload = parsed as { accessToken?: unknown; expires_on?: unknown; expiresOn?: unknown } | null;
  const token = typeof payload?.accessToken === "string" ? payload.accessToken.trim() : "";

  if (!token) {
    throw new Error("Azure CLI access token output did not contain accessToken");
  }

  let expiresAtMs: number | undefined;

  if (typeof payload?.expires_on === "number" && Number.isFinite(payload.expires_on)) {
    expiresAtMs = payload.expires_on * 1000;
  } else if (typeof payload?.expires_on === "string" && /^\d+$/.test(payload.expires_on.trim())) {
    expiresAtMs = Number(payload.expires_on.trim()) * 1000;
  } else if (typeof payload?.expiresOn === "string") {
    const parsedDate = Date.parse(payload.expiresOn);

    if (Number.isFinite(parsedDate)) {
      expiresAtMs = parsedDate;
    }
  }

  return {
    token,
    expiresAtMs: expiresAtMs ?? nowMs + defaultTokenLifetimeMs,
  };
}

function setHttpsProxy(env: NodeJS.ProcessEnv, httpsProxy: string | undefined): void {
  const trimmed = httpsProxy?.trim();

  if (!trimmed) {
    return;
  }

  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === "https_proxy") {
      delete env[key];
    }
  }

  env.HTTPS_PROXY = trimmed;
}

/**
 * Merges `user.exec.env` entries on top of the host environment for `kubelogin` execution.
 */
export function mergeKubeloginEnv(
  baseEnv: NodeJS.ProcessEnv,
  execEnv: readonly KubeconfigExecEnvVar[] | null | undefined,
  httpsProxy?: string,
): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...baseEnv };

  setHttpsProxy(merged, httpsProxy);

  for (const entry of execEnv ?? []) {
    if (entry.name) {
      merged[entry.name] = entry.value ?? "";
    }
  }

  return merged;
}

/**
 * Builds the process environment for the Azure CLI fallback, copying only an explicit allowlist
 * of safe, non-executable Azure configuration variables from `execEnv` so untrusted kubeconfigs
 * cannot inject `ComSpec`, `PATH`, `PYTHONPATH`, `LD_PRELOAD`, etc.
 */
export function buildAzCliEnv(
  baseEnv: NodeJS.ProcessEnv,
  execEnv: readonly KubeconfigExecEnvVar[] | null | undefined,
  httpsProxy?: string,
): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...baseEnv };

  setHttpsProxy(merged, httpsProxy);

  for (const entry of execEnv ?? []) {
    if (entry.name && safeAzCliExecEnvKeys.has(entry.name.toUpperCase())) {
      merged[entry.name] = entry.value ?? "";
    }
  }

  return merged;
}

/**
 * Formats a child-process failure without exposing `error.message` or `error.cmd`, which in Node.js
 * contain the full CLI argv (and could otherwise leak `--client-secret` or `--password` to logs).
 */
export function formatExecFailure(
  toolName: string,
  error: { stderr?: string; killed?: boolean; code?: unknown; signal?: unknown },
): string {
  const stderr = error.stderr?.trim();

  if (stderr) {
    return `Failed to acquire Azure Managed Prometheus token via ${toolName}: ${stderr}`;
  }

  if (error.killed) {
    return `Failed to acquire Azure Managed Prometheus token via ${toolName}: process timed out`;
  }

  if (error.code !== undefined && error.code !== null) {
    return `Failed to acquire Azure Managed Prometheus token via ${toolName}: exited with code ${String(error.code)}`;
  }

  if (error.signal) {
    return `Failed to acquire Azure Managed Prometheus token via ${toolName}: terminated by signal ${String(error.signal)}`;
  }

  return `Failed to acquire Azure Managed Prometheus token via ${toolName}`;
}
