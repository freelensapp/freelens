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

  const readKubeconfig = async () =>
    yaml.load(await di.inject(readFileInjectable)(kubeConfigPath)) as WrittenKubeconfig;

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

  it("writes the file as the exported config dumped with js-yaml", async () => {
    await request({ clusterId: "some-cluster-id", kubeConfigPath, newCurrentContext: "some-other-context" });

    expect(await di.inject(readFileInjectable)(kubeConfigPath)).toBe(`apiVersion: v1
kind: Config
clusters:
  - name: some-cluster
    cluster:
      server: https://localhost
      insecure-skip-tls-verify: false
users:
  - name: some-user
    user:
      token: some-token
contexts:
  - name: some-other-context
    context:
      cluster: some-cluster
      name: some-other-context
      user: some-user
preferences: {}
current-context: some-other-context
`);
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
