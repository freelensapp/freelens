/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import * as yaml from "js-yaml";
import { beforeEach, describe, expect, it } from "vitest";
import { Cluster } from "../../../../../common/cluster/cluster";
import fsInjectable from "../../../../../common/fs/fs.injectable";
import readFileInjectable from "../../../../../common/fs/read-file.injectable";
import writeFileInjectable from "../../../../../common/fs/write-file.injectable";
import readKubeconfigFileInjectable from "../../../../../common/kube-helpers/read-kubeconfig-file.injectable";
import lockFileInjectable from "../../../../../main/fs/lock-file.injectable";
import { getDiForUnitTesting } from "../../../../../main/getDiForUnitTesting";
import clustersStateInjectable from "../../../storage/common/state.injectable";
import removeClusterContextChannelListenerInjectable from "../remove-context-channel-listener.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { RemoveClusterContextRequest } from "../../common/remove-context-channel";

const kubeConfigPath = "/some/kubeconfig";

const kubeconfig = (contexts: string[], currentContext: string) =>
  yaml.dump({
    apiVersion: "v1",
    kind: "Config",
    clusters: [{ name: "some-cluster", cluster: { server: "https://localhost" } }],
    users: [{ name: "some-user", user: { token: "some-token" } }],
    contexts: contexts.map((name) => ({ name, context: { cluster: "some-cluster", user: "some-user" } })),
    "current-context": currentContext,
  });

interface WrittenKubeconfig {
  contexts?: { name: string }[];
  "current-context"?: string;
  users?: { name: string; user: Record<string, string> }[];
}

describe("the channel listener that removes the context of a cluster from its kubeconfig", () => {
  let di: DiContainer;
  let events: string[];
  let failRead: boolean;

  const request = (req: RemoveClusterContextRequest) =>
    di.inject(removeClusterContextChannelListenerInjectable).handler(req);

  const writeKubeconfig = (contents: string) => di.inject(writeFileInjectable)(kubeConfigPath, contents);

  const readKubeconfigText = () => di.inject(readFileInjectable)(kubeConfigPath);

  const readKubeconfig = async () => yaml.load(await readKubeconfigText()) as WrittenKubeconfig;

  beforeEach(async () => {
    di = getDiForUnitTesting();
    events = [];
    failRead = false;

    di.override(lockFileInjectable, () => async (filePath) => {
      events.push(`lock ${filePath}`);

      return async () => {
        events.push(`release ${filePath}`);
      };
    });

    di.override(readKubeconfigFileInjectable, (di) => {
      const fs = di.inject(fsInjectable);

      return async (filePath) => {
        events.push(`read ${filePath}`);

        if (failRead) {
          throw new Error("some read error");
        }

        return fs.readFile(filePath, "utf-8");
      };
    });

    di.override(writeFileInjectable, (di) => {
      const fs = di.inject(fsInjectable);

      return async (filePath, contents) => {
        events.push(`write ${filePath}`);
        await fs.ensureDir("/some");
        await fs.writeFile(filePath, contents);
      };
    });

    di.inject(clustersStateInjectable).set(
      "some-cluster-id",
      new Cluster({ id: "some-cluster-id", contextName: "some-context", kubeConfigPath }),
    );

    await writeKubeconfig(kubeconfig(["some-context", "some-other-context"], "some-context"));
    events = [];
  });

  it("removes the context of the cluster and keeps the current context", async () => {
    await writeKubeconfig(kubeconfig(["some-context", "some-other-context"], "some-other-context"));

    await request({ clusterId: "some-cluster-id", kubeConfigPath });

    const written = await readKubeconfig();

    expect(written.contexts?.map((context) => context.name)).toEqual(["some-other-context"]);
    expect(written["current-context"]).toBe("some-other-context");
  });

  it("sets the new current context", async () => {
    await request({ clusterId: "some-cluster-id", kubeConfigPath, newCurrentContext: "some-other-context" });

    const written = await readKubeconfig();

    expect(written.contexts?.map((context) => context.name)).toEqual(["some-other-context"]);
    expect(written["current-context"]).toBe("some-other-context");
  });

  describe("given a kubeconfig with fields, comments and a style of its own", () => {
    const issueKubeconfig = (currentContext: string) => `# my clusters
apiVersion: v1
kind: Config
preferences:
  colors: true
clusters:
- name: prod
  cluster:
    server: https://prod.example.com
    certificate-authority-data: Q0E=
    tls-server-name: api.prod.internal
    proxy-url: socks5://localhost:1080
    disable-compression: true
    extensions:
    - name: client.authentication.k8s.io/exec
      extension: {audience: prod}
users:
- name: prod-user
  user:
    exec:
      apiVersion: client.authentication.k8s.io/v1
      command: gke-gcloud-auth-plugin
      interactiveMode: IfAvailable
      provideClusterInfo: true
      installHint: Install gke-gcloud-auth-plugin
contexts:
- name: prod
  context: {cluster: prod, user: prod-user, namespace: apps}
- name: old
  context: {cluster: prod, user: prod-user}
current-context: ${currentContext}
extensions:
- name: my-tool
  extension: {foo: bar}
`;

    const withoutOld = (contents: string) =>
      contents.replace("- name: old\n  context: {cluster: prod, user: prod-user}\n", "");

    beforeEach(() => {
      di.inject(clustersStateInjectable).set(
        "old-cluster-id",
        new Cluster({ id: "old-cluster-id", contextName: "old", kubeConfigPath }),
      );
    });

    it("removes only the lines of the context", async () => {
      await writeKubeconfig(issueKubeconfig("prod"));

      await request({ clusterId: "old-cluster-id", kubeConfigPath });

      expect(await readKubeconfigText()).toBe(withoutOld(issueKubeconfig("prod")));
    });

    it("changes only the value of the current context besides", async () => {
      await writeKubeconfig(issueKubeconfig("old"));

      await request({ clusterId: "old-cluster-id", kubeConfigPath, newCurrentContext: "prod" });

      expect(await readKubeconfigText()).toBe(withoutOld(issueKubeconfig("prod")));
    });

    it("keeps the flow style and the comments between the entries", async () => {
      const contents = `clusters: [{name: prod, cluster: {server: "https://prod.example.com"}}]
users: [{name: prod-user, user: {token: abc}}]
contexts:
  # the first one
  - name: prod
    context: {cluster: prod, user: prod-user}

  # the one to remove
  - name: old # inline
    context:
      cluster: prod
      user: prod-user
  # the last one
  - {name: dev, context: {cluster: prod, user: prod-user}} # flow
current-context: 'old' # quoted
`;

      await writeKubeconfig(contents);

      await request({ clusterId: "old-cluster-id", kubeConfigPath, newCurrentContext: "dev" });

      expect(await readKubeconfigText()).toBe(`clusters: [{name: prod, cluster: {server: "https://prod.example.com"}}]
users: [{name: prod-user, user: {token: abc}}]
contexts:
  # the first one
  - name: prod
    context: {cluster: prod, user: prod-user}

  # the one to remove
  # the last one
  - {name: dev, context: {cluster: prod, user: prod-user}} # flow
current-context: 'dev' # quoted
`);
    });
  });

  it("keeps a change of the file made after the dialog was opened", async () => {
    // The dialog has read the file with two contexts; another program then adds one.
    await writeKubeconfig(kubeconfig(["some-context", "some-other-context", "some-added-context"], "some-context"));

    await request({ clusterId: "some-cluster-id", kubeConfigPath, newCurrentContext: "some-added-context" });

    const written = await readKubeconfig();

    expect(written.contexts?.map((context) => context.name)).toEqual(["some-other-context", "some-added-context"]);
    expect(written["current-context"]).toBe("some-added-context");
  });

  it("reads and writes the file under the lock, and releases it", async () => {
    await request({ clusterId: "some-cluster-id", kubeConfigPath });

    expect(events).toEqual([
      `lock ${kubeConfigPath}`,
      `read ${kubeConfigPath}`,
      `write ${kubeConfigPath}`,
      `release ${kubeConfigPath}`,
    ]);
  });

  it("releases the lock when reading the file fails", async () => {
    failRead = true;

    await expect(request({ clusterId: "some-cluster-id", kubeConfigPath })).rejects.toThrow("some read error");

    expect(events).toEqual([`lock ${kubeConfigPath}`, `read ${kubeConfigPath}`, `release ${kubeConfigPath}`]);
  });

  it("refuses a new current context that is not left in the file, without writing it", async () => {
    await expect(
      request({ clusterId: "some-cluster-id", kubeConfigPath, newCurrentContext: "some-context" }),
    ).rejects.toThrow('there is no context "some-context" left in the kubeconfig');

    expect(events).toEqual([`lock ${kubeConfigPath}`, `read ${kubeConfigPath}`, `release ${kubeConfigPath}`]);
    expect((await readKubeconfig()).contexts?.map((context) => context.name)).toEqual([
      "some-context",
      "some-other-context",
    ]);
  });

  it("refuses a file that is no longer a valid kubeconfig, without writing it", async () => {
    await writeKubeconfig("contexts:\n  - name: some-context\n    context: {}\n");

    await expect(request({ clusterId: "some-cluster-id", kubeConfigPath })).rejects.toThrow(
      "the kubeconfig is not valid",
    );

    expect(events).toEqual([
      `write ${kubeConfigPath}`,
      `lock ${kubeConfigPath}`,
      `read ${kubeConfigPath}`,
      `release ${kubeConfigPath}`,
    ]);
  });

  it("refuses a path that is not the kubeconfig of the cluster, without locking it", async () => {
    await expect(request({ clusterId: "some-cluster-id", kubeConfigPath: "/some/other/file" })).rejects.toThrow(
      '"/some/other/file" is not the kubeconfig of the cluster',
    );

    expect(events).toEqual([]);
  });

  it("refuses an unknown cluster, without locking anything", async () => {
    await expect(request({ clusterId: "some-unknown-cluster-id", kubeConfigPath })).rejects.toThrow(
      'there is no cluster "some-unknown-cluster-id"',
    );

    expect(events).toEqual([]);
  });
});
