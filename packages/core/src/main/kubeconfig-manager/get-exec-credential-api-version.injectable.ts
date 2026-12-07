/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { hasTypedProperty, isObject, isString, json } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import execFileInjectable from "../../common/fs/exec-file.injectable";
import userPreferencesStateInjectable from "../../features/user-preferences/common/state.injectable";

import type { Cluster } from "../../common/cluster/cluster";

export const modernExecCredentialApiVersion = "client.authentication.k8s.io/v1";
export const legacyExecCredentialApiVersion = "client.authentication.k8s.io/v1beta1";

export type ExecCredentialApiVersion = typeof modernExecCredentialApiVersion | typeof legacyExecCredentialApiVersion;

/**
 * The exec credential API version the proxy kubeconfig of a cluster is
 * written with, so that every client the cluster runs can parse it.
 */
export type GetExecCredentialApiVersion = (cluster: Cluster) => Promise<ExecCredentialApiVersion>;

interface ClientVersion {
  readonly major: number;
  readonly minor: number;
}

/**
 * Helm before 3.7 was built on Kubernetes client libraries older than 1.22,
 * and does not report their version itself.
 */
const helmClientVersion = (helmVersion: ClientVersion): ClientVersion =>
  helmVersion.major > 3 || (helmVersion.major === 3 && helmVersion.minor >= 7)
    ? { major: 1, minor: 22 }
    : { major: 1, minor: 21 };

/**
 * How long a binary may take to report its version. One that hangs, such as a
 * helm 2 looking for its server, would otherwise hold up every use of the
 * proxy kubeconfig; it is then read as one that cannot be run.
 */
const probeTimeout = 10_000;

/** Reads `v1.37`, as helm reports its client libraries, as well as a full version. */
const parseVersion = (text: string): ClientVersion | undefined => {
  const match = /^v?(\d+)\.(\d+)(?:\D|$)/.exec(text.trim());

  return match ? { major: Number(match[1]), minor: Number(match[2]) } : undefined;
};

/**
 * The bundled kubectl and helm and every kubectl Freelens downloads are built
 * on client libraries that understand `v1`, so only a binary the user chose,
 * for the cluster or in the global preferences, can need `v1beta1`. Its client
 * version is read once per path; a binary that cannot be run or read keeps
 * `v1`, as the cluster would without it.
 */
const getExecCredentialApiVersionInjectable = getInjectable({
  id: "get-exec-credential-api-version",

  instantiate: (di): GetExecCredentialApiVersion => {
    const state = di.inject(userPreferencesStateInjectable);
    const execFile = di.inject(execFileInjectable);

    const clientVersions = new Map<string, Promise<ClientVersion | undefined>>();

    const readKubectlClientVersion = async (path: string): Promise<ClientVersion | undefined> => {
      const result = await execFile(path, ["version", "--client", "--output", "json"], { timeout: probeTimeout });

      if (!result.callWasSuccessful) {
        return undefined;
      }

      const parsed = json.parse(result.response);

      if (
        !parsed.callWasSuccessful ||
        !isObject(parsed.response) ||
        !hasTypedProperty(parsed.response, "clientVersion", isObject) ||
        !hasTypedProperty(parsed.response.clientVersion, "gitVersion", isString)
      ) {
        return undefined;
      }

      return parseVersion(parsed.response.clientVersion.gitVersion);
    };

    const readHelmClientVersion = async (path: string): Promise<ClientVersion | undefined> => {
      const reported = await execFile(path, ["version", "--template", "{{.KubeClientVersion}}"], {
        timeout: probeTimeout,
      });
      const reportedVersion = reported.callWasSuccessful ? parseVersion(reported.response) : undefined;

      if (reportedVersion) {
        return reportedVersion;
      }

      const helm = await execFile(path, ["version", "--template", "{{.Version}}"], { timeout: probeTimeout });
      const helmVersion = helm.callWasSuccessful ? parseVersion(helm.response) : undefined;

      return helmVersion && helmClientVersion(helmVersion);
    };

    const clientVersionOf = (kind: "kubectl" | "helm", path: string) => {
      const key = `${kind}:${path}`;
      let version = clientVersions.get(key);

      if (!version) {
        version = (kind === "kubectl" ? readKubectlClientVersion(path) : readHelmClientVersion(path)).catch(
          () => undefined,
        );
        clientVersions.set(key, version);
        // A binary that cannot be read now may be put in place later.
        void version.then((read) => read ?? clientVersions.delete(key));
      }

      return version;
    };

    return async (cluster) => {
      const kubectlPath =
        cluster.preferences.kubectlPath || (!state.downloadKubectlBinaries && state.kubectlBinariesPath) || undefined;
      const helmPath = cluster.preferences.helmPath || state.helmBinariesPath || undefined;

      const clients = await Promise.all([
        kubectlPath && clientVersionOf("kubectl", kubectlPath),
        helmPath && clientVersionOf("helm", helmPath),
      ]);

      const legacy = clients.some((client) => client && client.major === 1 && client.minor < 22);

      return legacy ? legacyExecCredentialApiVersion : modernExecCredentialApiVersion;
    };
  },
});

export default getExecCredentialApiVersionInjectable;
