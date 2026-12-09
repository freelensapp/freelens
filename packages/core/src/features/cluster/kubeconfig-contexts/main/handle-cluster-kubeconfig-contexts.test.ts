/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import writeFileInjectable from "../../../../common/fs/write-file.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import clustersStateInjectable from "../../storage/common/state.injectable";
import handleClusterKubeconfigContextsInjectable from "./handle-cluster-kubeconfig-contexts.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

const kubeConfigPath = "/some/kubeconfig";

const validKubeconfig = `
apiVersion: v1
kind: Config
clusters:
- name: some-cluster
  cluster:
    server: https://localhost
users:
- name: some-user
  user:
    token: some-token
contexts:
- name: some-context
  context:
    cluster: some-cluster
    user: some-user
    namespace: some-namespace
- name: some-other-context
  context:
    cluster: some-cluster
    user: some-user
current-context: some-other-context
`;

describe("the channel listener that reads the contexts of the kubeconfig of a cluster", () => {
  let di: DiContainer;

  const request = (clusterId: string) => di.inject(handleClusterKubeconfigContextsInjectable).handler(clusterId);

  const writeKubeconfig = (contents: string) => di.inject(writeFileInjectable)(kubeConfigPath, contents);

  beforeEach(() => {
    di = getDiForUnitTesting();

    const cluster = new Cluster({
      id: "some-cluster-id",
      contextName: "some-context",
      kubeConfigPath,
    });

    di.inject(clustersStateInjectable).set(cluster.id, cluster);
  });

  it("answers with the current context and the name and namespace of every context", async () => {
    await writeKubeconfig(validKubeconfig);

    expect(await request("some-cluster-id")).toEqual({
      currentContext: "some-other-context",
      contexts: [
        { name: "some-context", namespace: "some-namespace" },
        { name: "some-other-context", namespace: undefined },
      ],
      error: undefined,
    });
  });

  it("answers with the error and the valid contexts of a kubeconfig that does not validate", async () => {
    await writeKubeconfig(
      `${validKubeconfig}- name: some-context-without-a-cluster\n  context:\n    user: some-user\n`.replace(
        "current-context: some-other-context\n",
        "",
      ),
    );

    const answer = await request("some-cluster-id");

    expect(answer.error).toMatch(/"contexts\[2\]\.context\.cluster" is required/);
    expect(answer.contexts.map(({ name }) => name)).toEqual(["some-context", "some-other-context"]);
  });

  it("answers with the error of a kubeconfig that is not YAML", async () => {
    await writeKubeconfig("contexts: [");

    const answer = await request("some-cluster-id");

    expect(answer.contexts).toEqual([]);
    expect(answer.error).toBeTruthy();
  });

  it("answers with the error of a kubeconfig that cannot be read", async () => {
    const answer = await request("some-cluster-id");

    expect(answer.contexts).toEqual([]);
    expect(answer.error).toMatch(/ENOENT/);
  });

  it("answers with an error for a cluster that main does not know", async () => {
    expect(await request("some-unknown-cluster-id")).toEqual({
      currentContext: "",
      contexts: [],
      error: 'there is no cluster "some-unknown-cluster-id"',
    });
  });
});
