/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import readDirectoryInjectable from "../../../common/fs/read-directory.injectable";
import readFileInjectable from "../../../common/fs/read-file.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import handleAddPastedKubeconfigInjectable from "./handle-add-pasted-kubeconfig.injectable";
import handleParsePastedKubeconfigInjectable from "./handle-parse-pasted-kubeconfig.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

const kubeconfig = `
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
- name: some-context-with-an-unknown-user
  context:
    cluster: some-cluster
    user: some-unknown-user
current-context: some-context
`;

describe("the kubeconfig pasted into the add cluster view", () => {
  let di: DiContainer;

  beforeEach(() => {
    di = getDiForUnitTesting();
  });

  describe("when main parses it", () => {
    const parse = (content: string) => di.inject(handleParsePastedKubeconfigInjectable).handler(content);

    it("answers with every context and why it cannot be added", async () => {
      expect(await parse(kubeconfig)).toEqual({
        contexts: [
          { name: "some-context", error: undefined },
          {
            name: "some-context-with-an-unknown-user",
            error: "Error: No valid user object provided in kubeconfig for context 'some-context-with-an-unknown-user'",
          },
        ],
        error: undefined,
      });
    });

    it("answers with the validation error as the view shows it", async () => {
      const answer = await parse(kubeconfig.replace("    server: https://localhost\n", "    some-field: some-value\n"));

      expect(answer.error).toBe('ValidationError: "clusters[0].cluster.server" is required');
      expect(answer.contexts).toEqual([
        {
          name: "some-context",
          error: "Error: No valid cluster object provided in kubeconfig for context 'some-context'",
        },
        {
          name: "some-context-with-an-unknown-user",
          error:
            "Error: No valid cluster object provided in kubeconfig for context 'some-context-with-an-unknown-user'",
        },
      ]);
    });

    it("answers with no contexts for an empty paste", async () => {
      expect(await parse("{}")).toEqual({ contexts: [], error: undefined });
    });

    it("answers with the error of a context that cannot be read", async () => {
      expect(await parse("contexts:\n- name: some-context\n")).toEqual({
        contexts: [],
        error: "Error: contexts[0].context is missing",
      });
    });

    it("answers with the error of a paste that is not YAML", async () => {
      const answer = await parse("contexts: [");

      expect(answer.contexts).toEqual([]);
      expect(answer.error).toMatch(/^YAMLException: /);
    });
  });

  describe("when main adds it", () => {
    const add = (content: string) => di.inject(handleAddPastedKubeconfigInjectable).handler(content);

    beforeEach(() => {
      di.override(directoryForKubeConfigsInjectable, () => "/some-user-data/kubeconfigs");
    });

    it("writes it to a new file of the kubeconfigs of Freelens", async () => {
      const directoryForKubeConfigs = di.inject(directoryForKubeConfigsInjectable);

      expect(await add(kubeconfig)).toEqual({ callWasSuccessful: true });

      const files = await di.inject(readDirectoryInjectable)(directoryForKubeConfigs);

      expect(files).toHaveLength(1);
      expect(
        await di.inject(readFileInjectable)(di.inject(joinPathsInjectable)(directoryForKubeConfigs, files[0])),
      ).toBe(kubeconfig);
    });

    it("writes only the owner can read it", async () => {
      const writeFile = vi.fn(async () => {});

      di.override(writeFileInjectable, () => writeFile);
      await add(kubeconfig);

      expect(writeFile).toHaveBeenCalledWith(expect.any(String), kubeconfig, { encoding: "utf-8", mode: 0o600 });
    });

    it("answers with the error as the view shows it when the file cannot be written", async () => {
      di.override(writeFileInjectable, () => async () => {
        throw new Error("EACCES: permission denied");
      });

      expect(await add(kubeconfig)).toEqual({ callWasSuccessful: false, error: "Error: EACCES: permission denied" });
    });
  });
});
