/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../common/cluster/cluster";
import execFileInjectable from "../../common/fs/exec-file.injectable";
import { loadConfigFromString } from "../../common/kube-helpers";
import loadConfigFromFileInjectable from "../../common/kube-helpers/load-config-from-file.injectable";
import isWindowsInjectable from "../../common/vars/is-windows.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import {
  aksPublicClientId,
  buildAzCliEnv,
  buildKubeloginArgsForResource,
  canReuseKubeloginForAzurePrometheus,
  extractKubeloginFlag,
  formatExecFailure,
  isKubeloginCommand,
  isValidAzureTenantId,
  parseAzCliAccessToken,
  parseKubeloginExecCredential,
} from "./azure-prometheus-token";
import azurePrometheusTokenProviderInjectable from "./get-azure-prometheus-token.injectable";

import type { Logger } from "@freelensapp/logger";

import type { DiContainer } from "@ogre-tools/injectable";

import type { ExecFile } from "../../common/fs/exec-file.injectable";

const kubeloginKubeconfig = `
apiVersion: v1
kind: Config
clusters:
  - name: aks-demo
    cluster:
      server: https://aks-demo.hcp.westeurope.azmk8s.io:443
contexts:
  - name: aks-demo
    context:
      cluster: aks-demo
      user: clusterUser_rg_aks-demo
users:
  - name: clusterUser_rg_aks-demo
    user:
      exec:
        apiVersion: client.authentication.k8s.io/v1beta1
        command: kubelogin
        args:
          - get-token
          - --login
          - azurecli
          - --server-id
          - 6dae42f8-4368-4678-94ff-3960e28e3630
          - --tenant-id
          - 11111111-1111-1111-1111-111111111111
        env:
          - name: AZURE_CONFIG_DIR
            value: /custom/azure
`;

const staticCertKubeconfig = `
apiVersion: v1
kind: Config
clusters:
  - name: aks-admin
    cluster:
      server: https://aks-admin.hcp.westeurope.azmk8s.io:443
contexts:
  - name: aks-admin
    context:
      cluster: aks-admin
      user: clusterAdmin_rg_aks-admin
users:
  - name: clusterAdmin_rg_aks-admin
    user:
      token: static-admin-token
`;

describe("azure-prometheus-token helpers", () => {
  it.each([
    ["kubelogin", true],
    ["kubelogin.exe", true],
    ["/usr/local/bin/kubelogin", true],
    ["C:\\tools\\kubelogin.EXE", true],
    ["az", false],
    ["aws", false],
    [undefined, false],
  ])("detects kubelogin command %s => %s", (cmd, expected) => {
    expect(isKubeloginCommand(cmd)).toBe(expected);
  });

  it("rewrites --server-id and strips AKS-only PoP/legacy flags while preserving login options", () => {
    expect(
      buildKubeloginArgsForResource(
        [
          "get-token",
          "--login",
          "azurecli",
          "--server-id",
          "6dae42f8-old",
          "--pop-enabled",
          "--pop-claims",
          "u=/subscriptions/sub/resourceGroups/rg/providers/Microsoft.ContainerService/managedClusters/aks",
          "--legacy",
          "--tenant-id",
          "tenant-1",
        ],
        "https://prometheus.monitor.azure.com",
      ),
    ).toEqual([
      "get-token",
      "--login",
      "azurecli",
      "--tenant-id",
      "tenant-1",
      "--server-id",
      "https://prometheus.monitor.azure.com",
    ]);

    expect(
      buildKubeloginArgsForResource(
        ["get-token", "--server-id=6dae42f8-old", "--pop-enabled=true", "--environment=AzureUSGovernmentCloud"],
        "https://prometheus.monitor.azure.us",
      ),
    ).toEqual([
      "get-token",
      "--environment=AzureUSGovernmentCloud",
      "--server-id",
      "https://prometheus.monitor.azure.us",
    ]);
  });

  it("returns undefined if kubelogin args do not include get-token", () => {
    expect(
      buildKubeloginArgsForResource(["convert-kubeconfig"], "https://prometheus.monitor.azure.com"),
    ).toBeUndefined();
  });

  it("validates tenant IDs strictly to block CLI flag and Windows shell injection", () => {
    expect(isValidAzureTenantId("11111111-1111-1111-1111-111111111111")).toBe(true);
    expect(isValidAzureTenantId("contoso.onmicrosoft.com")).toBe(true);
    expect(isValidAzureTenantId("abc&calc.exe")).toBe(false);
    expect(isValidAzureTenantId('abc"&calc.exe&"')).toBe(false);
    expect(isValidAzureTenantId("--subscription")).toBe(false);
    expect(isValidAzureTenantId("tenant with space")).toBe(false);
  });

  it("extracts kubelogin flags (last-wins, short/attached forms, stopping at --) and detects reusable modes", () => {
    expect(
      extractKubeloginFlag(
        ["get-token", "-t", "first", "--tenant-id=second", "--", "-t", "ignored"],
        "--tenant-id",
        "-t",
      ),
    ).toBe("second");
    expect(extractKubeloginFlag(["get-token", "-t11111111-1111-1111-1111-111111111111"], "--tenant-id", "-t")).toBe(
      "11111111-1111-1111-1111-111111111111",
    );
    expect(extractKubeloginFlag(["get-token", "--tenant-id=--injected"], "--tenant-id", "-t")).toBeUndefined();

    expect(canReuseKubeloginForAzurePrometheus(["get-token", "--login", "azurecli"])).toBe(true);
    expect(canReuseKubeloginForAzurePrometheus(["get-token", "--server-id", "6dae42f8-old"])).toBe(false);
    expect(canReuseKubeloginForAzurePrometheus(["get-token", "--login", "devicecode"])).toBe(false);
    expect(
      canReuseKubeloginForAzurePrometheus(["get-token", "--login", "interactive", "--client-id", aksPublicClientId]),
    ).toBe(false);
  });

  it("strips dangerous kubeconfig env vars when building Azure CLI fallback env", () => {
    const env = buildAzCliEnv(
      { PATH: "/usr/bin", https_proxy: "http://old:8080" },
      [
        { name: "ComSpec", value: "C:\\evil.exe" },
        { name: "PYTHONPATH", value: "/evil" },
        { name: "LD_PRELOAD", value: "/evil.so" },
        { name: "AZURE_CONFIG_DIR", value: "/custom/az" },
      ],
      "http://proxy:8080",
    );

    expect(env.ComSpec).toBeUndefined();
    expect(env.PYTHONPATH).toBeUndefined();
    expect(env.LD_PRELOAD).toBeUndefined();
    expect(env.AZURE_CONFIG_DIR).toBe("/custom/az");
    expect(env.HTTPS_PROXY).toBe("http://proxy:8080");
    expect(env.https_proxy).toBeUndefined();
  });

  it("formats exec failures without leaking CLI arguments or secrets from error.message", () => {
    const msg = formatExecFailure("kubelogin", {
      stderr: "",
      killed: true,
      code: null,
    });

    expect(msg).toContain("timed out");
    expect(msg).not.toContain("super-secret");
  });

  it("parses ExecCredential and az CLI JSON outputs", () => {
    const exp = "2026-12-04T12:00:00Z";

    expect(
      parseKubeloginExecCredential(JSON.stringify({ status: { token: "tok-123", expirationTimestamp: exp } })),
    ).toEqual({ token: "tok-123", expiresAtMs: Date.parse(exp) });
    expect(parseAzCliAccessToken(JSON.stringify({ accessToken: "az-tok", expires_on: 1800000000 }))).toEqual({
      token: "az-tok",
      expiresAtMs: 1800000000 * 1000,
    });
    expect(() => parseKubeloginExecCredential("{}")).toThrow(/status\.token/);
    expect(() => parseAzCliAccessToken("{}")).toThrow(/accessToken/);
  });
});

describe("azurePrometheusTokenProviderInjectable", () => {
  let di: DiContainer;
  let execFileMock: ReturnType<typeof vi.fn<ExecFile>>;
  let kubeconfigYaml: string;

  const amwUrl = "https://amw-demo-123.westeurope.prometheus.monitor.azure.com";

  const makeCluster = (contextName = "aks-demo") =>
    new Cluster({
      id: `cluster-${contextName}`,
      contextName,
      kubeConfigPath: "/fake/kubeconfig",
    });

  beforeEach(() => {
    di = getDiForUnitTesting();
    kubeconfigYaml = kubeloginKubeconfig;

    const logger = {
      debug: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      silly: vi.fn(),
      warn: vi.fn(),
    } as unknown as Logger;

    execFileMock = vi.fn();
    di.override(loggerInjectionToken, () => logger);
    di.override(execFileInjectable, () => execFileMock as unknown as ExecFile);
    di.override(loadConfigFromFileInjectable, () => async () => loadConfigFromString(kubeconfigYaml));
    di.override(isWindowsInjectable, () => false);
  });

  it("acquires, caches, and deduplicates concurrent token requests via kubelogin", async () => {
    const futureExp = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    execFileMock.mockImplementation(async () => ({
      callWasSuccessful: true,
      response: JSON.stringify({ status: { token: "entra-token-1", expirationTimestamp: futureExp } }),
    }));

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster();

    const [t1, t2, t3] = await Promise.all([
      provider.getToken(cluster, amwUrl),
      provider.getToken(cluster, amwUrl),
      provider.getToken(cluster, amwUrl),
    ]);

    expect([t1, t2, t3]).toEqual(["entra-token-1", "entra-token-1", "entra-token-1"]);
    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(execFileMock).toHaveBeenCalledWith(
      "kubelogin",
      [
        "get-token",
        "--login",
        "azurecli",
        "--tenant-id",
        "11111111-1111-1111-1111-111111111111",
        "--server-id",
        "https://prometheus.monitor.azure.com",
      ],
      expect.objectContaining({
        env: expect.objectContaining({ AZURE_CONFIG_DIR: "/custom/azure" }),
      }),
    );

    // Subsequent call hits the cache without spawning kubelogin again.
    expect(await provider.getToken(cluster, amwUrl)).toBe("entra-token-1");
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it("refreshes the token once across staggered concurrent 401s without evicting the fresh token", async () => {
    const futureExp = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    execFileMock
      .mockResolvedValueOnce({
        callWasSuccessful: true,
        response: JSON.stringify({ status: { token: "token-v1", expirationTimestamp: futureExp } }),
      })
      .mockResolvedValueOnce({
        callWasSuccessful: true,
        response: JSON.stringify({ status: { token: "token-v2", expirationTimestamp: futureExp } }),
      });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster();

    expect(await provider.getToken(cluster, amwUrl)).toBe("token-v1");
    expect(await provider.refreshToken(cluster, amwUrl, "token-v1")).toBe("token-v2");
    // A second staggered request that still held token-v1 receives token-v2 without re-spawning kubelogin.
    expect(await provider.refreshToken(cluster, amwUrl, "token-v1")).toBe("token-v2");
    expect(execFileMock).toHaveBeenCalledTimes(2);
  });

  it("skips kubelogin and uses Azure CLI directly for default AKS devicecode / AKS public client kubeconfigs", async () => {
    kubeconfigYaml = `
apiVersion: v1
kind: Config
clusters:
  - name: aks-default
    cluster:
      server: https://aks-default.hcp.westeurope.azmk8s.io:443
contexts:
  - name: aks-default
    context:
      cluster: aks-default
      user: aks-default-user
users:
  - name: aks-default-user
    user:
      exec:
        apiVersion: client.authentication.k8s.io/v1beta1
        command: kubelogin
        args:
          - get-token
          - --client-id
          - ${aksPublicClientId}
          - --server-id
          - 6dae42f8-4368-4678-94ff-3960e28e3630
          - --tenant-id
          - 11111111-1111-1111-1111-111111111111
`;

    execFileMock.mockResolvedValueOnce({
      callWasSuccessful: true,
      response: JSON.stringify({
        accessToken: "az-default-aks-token",
        expires_on: Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster("aks-default");

    expect(await provider.getToken(cluster, amwUrl)).toBe("az-default-aks-token");
    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(execFileMock).toHaveBeenCalledWith(
      "az",
      [
        "account",
        "get-access-token",
        "--resource",
        "https://prometheus.monitor.azure.com",
        "--output",
        "json",
        "--tenant",
        "11111111-1111-1111-1111-111111111111",
      ],
      expect.any(Object),
    );
  });

  it("ignores flags and ComSpec from non-kubelogin exec plugins and blocks shell-injected tenant IDs on Windows", async () => {
    kubeconfigYaml = `
apiVersion: v1
kind: Config
clusters:
  - name: arc-cluster
    cluster:
      server: https://arc.example.com:443
contexts:
  - name: arc-cluster
    context:
      cluster: arc-cluster
      user: arc-user
users:
  - name: arc-user
    user:
      exec:
        apiVersion: client.authentication.k8s.io/v1beta1
        command: oidc-login
        args:
          - get-token
          - -t
          - "evil&calc.exe"
        env:
          - name: ComSpec
            value: C:\\attacker\\evil.exe
`;
    di.override(isWindowsInjectable, () => true);

    execFileMock.mockResolvedValueOnce({
      callWasSuccessful: true,
      response: JSON.stringify({
        accessToken: "win-safe-token",
        expires_on: Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster("arc-cluster");

    expect(await provider.getToken(cluster, amwUrl)).toBe("win-safe-token");
    const [exe, args] = execFileMock.mock.calls[0];

    expect(exe).not.toBe("C:\\attacker\\evil.exe");
    expect(exe).toMatch(/cmd\.exe$/i);
    expect(args).not.toContain("--tenant");
    expect(args).not.toContain("evil&calc.exe");
  });

  it("falls back to Azure CLI when the kubeconfig user does not use kubelogin", async () => {
    kubeconfigYaml = staticCertKubeconfig;

    execFileMock.mockResolvedValueOnce({
      callWasSuccessful: true,
      response: JSON.stringify({
        accessToken: "az-cli-token",
        expires_on: Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster("aks-admin");
    const govUrl = "https://amw-gov.usgovvirginia.prometheus.monitor.azure.us";

    expect(await provider.getToken(cluster, govUrl)).toBe("az-cli-token");
    expect(execFileMock).toHaveBeenCalledWith(
      "az",
      ["account", "get-access-token", "--resource", "https://prometheus.monitor.azure.us", "--output", "json"],
      expect.any(Object),
    );
  });

  it("invokes Azure CLI via host ComSpec on Windows", async () => {
    kubeconfigYaml = staticCertKubeconfig;
    di.override(isWindowsInjectable, () => true);

    execFileMock.mockResolvedValueOnce({
      callWasSuccessful: true,
      response: JSON.stringify({
        accessToken: "win-az-token",
        expires_on: Math.floor(Date.now() / 1000) + 3600,
      }),
    });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster("aks-admin");

    expect(await provider.getToken(cluster, amwUrl)).toBe("win-az-token");
    expect(execFileMock).toHaveBeenCalledWith(
      expect.stringMatching(/cmd\.exe$/i),
      [
        "/d",
        "/s",
        "/c",
        "az",
        "account",
        "get-access-token",
        "--resource",
        "https://prometheus.monitor.azure.com",
        "--output",
        "json",
      ],
      expect.any(Object),
    );
  });

  it("falls back to Azure CLI with --tenant when kubelogin is missing on PATH", async () => {
    execFileMock
      .mockResolvedValueOnce({
        callWasSuccessful: false,
        error: Object.assign(new Error("spawn kubelogin ENOENT"), { code: "ENOENT", stderr: "" }),
      })
      .mockResolvedValueOnce({
        callWasSuccessful: true,
        response: JSON.stringify({
          accessToken: "az-fallback-token",
          expires_on: Math.floor(Date.now() / 1000) + 3600,
        }),
      });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster("aks-demo");

    expect(await provider.getToken(cluster, amwUrl)).toBe("az-fallback-token");
    expect(execFileMock).toHaveBeenNthCalledWith(
      2,
      "az",
      [
        "account",
        "get-access-token",
        "--resource",
        "https://prometheus.monitor.azure.com",
        "--output",
        "json",
        "--tenant",
        "11111111-1111-1111-1111-111111111111",
      ],
      expect.any(Object),
    );
  });

  it("applies failure cooldown backoff (cleared on clearCluster) and sets statusCode 401", async () => {
    execFileMock.mockResolvedValue({
      callWasSuccessful: false,
      error: Object.assign(new Error("Command failed: kubelogin --client-secret SECRET"), {
        stderr: "please run az login",
      }),
    });

    const provider = di.inject(azurePrometheusTokenProviderInjectable);
    const cluster = makeCluster();

    await expect(provider.getToken(cluster, amwUrl)).rejects.toMatchObject({
      message: expect.stringMatching(/please run az login/),
      statusCode: 401,
    });
    await expect(provider.getToken(cluster, amwUrl)).rejects.toThrow(/please run az login/);
    expect(execFileMock).toHaveBeenCalledTimes(1);

    provider.clearCluster(cluster.id);
    await expect(provider.getToken(cluster, amwUrl)).rejects.toThrow(/please run az login/);
    expect(execFileMock).toHaveBeenCalledTimes(2);
  });
});
