/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../common/cluster/cluster";
import execFileInjectable from "../../common/fs/exec-file.injectable";
import userPreferencesStateInjectable from "../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import getExecCredentialApiVersionInjectable, {
  legacyExecCredentialApiVersion,
  modernExecCredentialApiVersion,
} from "./get-exec-credential-api-version.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type { ExecFile, ExecFileError } from "../../common/fs/exec-file.injectable";
import type { UserPreferencesState } from "../../features/user-preferences/common/state.injectable";
import type { GetExecCredentialApiVersion } from "./get-exec-credential-api-version.injectable";

describe("getExecCredentialApiVersion", () => {
  let di: DiContainer;
  let cluster: Cluster;
  let state: UserPreferencesState;
  let outputs: Record<string, string | undefined>;
  let execFile: Mock;
  let getExecCredentialApiVersion: GetExecCredentialApiVersion;

  const kubectlOutput = (gitVersion: string) => JSON.stringify({ clientVersion: { gitVersion } });

  beforeEach(() => {
    di = getDiForUnitTesting();
    outputs = {};
    execFile = vi.fn(async (path: string, args: string[]) => {
      const output = outputs[[path, ...args].join(" ")];

      return output === undefined
        ? { callWasSuccessful: false, error: { stderr: "" } as ExecFileError }
        : { callWasSuccessful: true, response: output };
    });
    di.override(execFileInjectable, () => execFile as unknown as ExecFile);

    state = di.inject(userPreferencesStateInjectable);
    state.downloadKubectlBinaries = true;
    state.kubectlBinariesPath = undefined;
    state.helmBinariesPath = undefined;

    cluster = new Cluster({ id: "some-cluster-id", contextName: "some-context", kubeConfigPath: "/some-kubeconfig" });
    getExecCredentialApiVersion = di.inject(getExecCredentialApiVersionInjectable);
  });

  it("uses v1 without running anything when the cluster runs only Freelens' own binaries", async () => {
    expect(await getExecCredentialApiVersion(cluster)).toBe(modernExecCredentialApiVersion);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("uses v1beta1 for a cluster's own kubectl older than 1.22", async () => {
    cluster.preferences.kubectlPath = "/opt/kubectl-1.16";
    outputs["/opt/kubectl-1.16 version --client --output json"] = kubectlOutput("v1.16.14");

    expect(await getExecCredentialApiVersion(cluster)).toBe(legacyExecCredentialApiVersion);
  });

  it("uses v1 for a cluster's own kubectl of 1.22 or newer", async () => {
    cluster.preferences.kubectlPath = "/opt/kubectl-1.22";
    outputs["/opt/kubectl-1.22 version --client --output json"] = kubectlOutput("v1.22.0");

    expect(await getExecCredentialApiVersion(cluster)).toBe(modernExecCredentialApiVersion);
  });

  it("reads the global kubectl only when downloading kubectl is turned off", async () => {
    state.kubectlBinariesPath = "/opt/kubectl-1.16";
    outputs["/opt/kubectl-1.16 version --client --output json"] = kubectlOutput("v1.16.14");

    expect(await getExecCredentialApiVersion(cluster)).toBe(modernExecCredentialApiVersion);

    state.downloadKubectlBinaries = false;

    expect(await getExecCredentialApiVersion(cluster)).toBe(legacyExecCredentialApiVersion);
  });

  it("uses v1beta1 for a helm that reports client libraries older than 1.22", async () => {
    cluster.preferences.helmPath = "/opt/helm";
    outputs["/opt/helm version --template {{.KubeClientVersion}}"] = "v1.21";

    expect(await getExecCredentialApiVersion(cluster)).toBe(legacyExecCredentialApiVersion);
  });

  it("uses the global helm when the cluster names none", async () => {
    state.helmBinariesPath = "/opt/helm";
    outputs["/opt/helm version --template {{.KubeClientVersion}}"] = "v1.21";

    expect(await getExecCredentialApiVersion(cluster)).toBe(legacyExecCredentialApiVersion);
  });

  it.each([
    ["v3.6.3", legacyExecCredentialApiVersion],
    ["v3.7.0", modernExecCredentialApiVersion],
    ["v2.17.0", legacyExecCredentialApiVersion],
  ])("falls back to the version of a helm %s that does not report its client libraries", async (version, expected) => {
    cluster.preferences.helmPath = "/opt/helm";
    outputs["/opt/helm version --template {{.Version}}"] = version;

    expect(await getExecCredentialApiVersion(cluster)).toBe(expected);
  });

  it("keeps v1 for a binary that cannot be run", async () => {
    cluster.preferences.kubectlPath = "/opt/missing-kubectl";
    cluster.preferences.helmPath = "/opt/missing-helm";

    expect(await getExecCredentialApiVersion(cluster)).toBe(modernExecCredentialApiVersion);
  });

  it("runs a binary once per path", async () => {
    cluster.preferences.kubectlPath = "/opt/kubectl-1.16";
    outputs["/opt/kubectl-1.16 version --client --output json"] = kubectlOutput("v1.16.14");

    await getExecCredentialApiVersion(cluster);
    await getExecCredentialApiVersion(cluster);

    expect(execFile).toHaveBeenCalledOnce();
  });

  it("runs again a binary that could not be read before", async () => {
    cluster.preferences.kubectlPath = "/opt/kubectl-1.16";

    expect(await getExecCredentialApiVersion(cluster)).toBe(modernExecCredentialApiVersion);

    outputs["/opt/kubectl-1.16 version --client --output json"] = kubectlOutput("v1.16.14");

    expect(await getExecCredentialApiVersion(cluster)).toBe(legacyExecCredentialApiVersion);
  });
});
