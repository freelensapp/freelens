/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import readFolderFilesInjectable from "../../features/extension-api-files/main/read-folder-files.injectable";
import { getDiForUnitTesting } from "../../main/getDiForUnitTesting";
import kubectlApplyAllInjectable from "../../main/kubectl/kubectl-apply-all.injectable";
import appPathsStateInjectable from "../app-paths/app-paths-state.injectable";
import directoryForUserDataInjectable from "../app-paths/directory-for-user-data/directory-for-user-data.injectable";
import createResourceStackInjectable from "../k8s/create-resource-stack.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { KubernetesCluster } from "../catalog-entities";

describe("create resource stack tests", () => {
  let di: DiContainer;
  let cluster: KubernetesCluster;

  beforeEach(async () => {
    di = getDiForUnitTesting();
    cluster = {
      getId: () => "test-cluster",
    } as any;

    di.override(readFolderFilesInjectable, () => () => Promise.resolve([["file1", "filecontents"]]));
    di.override(appPathsStateInjectable, () => ({
      get: () => ({}),
    }));
    di.override(directoryForUserDataInjectable, () => "/some-directory-for-user-data");
  });

  describe("kubectlApplyFolder", () => {
    it("returns response", async () => {
      di.override(
        kubectlApplyAllInjectable,
        () => () =>
          Promise.resolve({
            callWasSuccessful: true as const,
            response: "success",
          }),
      );

      const createResourceStack = di.inject(createResourceStackInjectable);
      const resourceStack = createResourceStack(cluster, "test");

      const response = await resourceStack.kubectlApplyFolder("/foo/bar");

      expect(response).toEqual("success");
    });

    it("throws on error", async () => {
      di.override(
        kubectlApplyAllInjectable,
        () => () =>
          Promise.resolve({
            callWasSuccessful: false as const,
            error: "No permissions",
          }),
      );

      const createResourceStack = di.inject(createResourceStackInjectable);
      const resourceStack = createResourceStack(cluster, "test");

      await expect(() => resourceStack.kubectlApplyFolder("/foo/bar")).rejects.toThrow("No permissions");
    });

    it("applies the resources of the files in the order the folder gives them, rendering only the .hb ones", async () => {
      const kubectlApplyAll = vi.fn().mockResolvedValue({ callWasSuccessful: true as const, response: "success" });
      const readFolderFiles = vi.fn().mockResolvedValue([
        ["b.yaml", "kind: ConfigMap\nmetadata:\n  name: b-{{name}}\n"],
        ["a.yaml.hb", "kind: ConfigMap\nmetadata:\n  name: a-{{name}}\n  labels:\n    keep: me\n"],
        ["empty.yaml", "  \n"],
      ]);

      di.override(kubectlApplyAllInjectable, () => kubectlApplyAll);
      di.override(readFolderFilesInjectable, () => readFolderFiles);

      const resourceStack = di.inject(createResourceStackInjectable)(cluster, "test");

      await resourceStack.kubectlApplyFolder("/foo/bar", { name: "rendered" });

      expect(readFolderFiles).toHaveBeenCalledWith("/foo/bar");
      expect(kubectlApplyAll).toHaveBeenCalledWith({
        clusterId: "test-cluster",
        extraArgs: ["-l", "app.kubernetes.io/name=test"],
        resources: [
          expect.stringMatching(/name: b-\{\{name\}\}/),
          expect.stringMatching(/keep: me[\s\S]*name: a-rendered/),
        ],
      });

      const [b, a] = kubectlApplyAll.mock.calls[0][0].resources;

      for (const resource of [a, b]) {
        expect(resource).toContain("app.kubernetes.io/name: test");
        expect(resource).toContain("app.kubernetes.io/created-by: resource-stack");
      }
    });

    it("rejects with the error of reading the folder", async () => {
      di.override(readFolderFilesInjectable, () => () => Promise.reject(new Error("/foo/bar is not an absolute path")));

      const resourceStack = di.inject(createResourceStackInjectable)(cluster, "test");

      await expect(() => resourceStack.kubectlApplyFolder("/foo/bar")).rejects.toThrow(
        "/foo/bar is not an absolute path",
      );
    });
  });
});
