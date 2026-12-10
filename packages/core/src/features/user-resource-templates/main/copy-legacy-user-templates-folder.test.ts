/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logInfoInjectionToken, logWarningInjectionToken } from "@freelensapp/logger";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import homeDirectoryPathInjectable from "../../../common/os/home-directory-path.injectable";
import copyInjectable from "../../../main/fs/copy.injectable";
import fsInjectable from "../../../main/fs/fs.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import copyLegacyUserResourceTemplatesFolderInjectable from "./copy-legacy-user-templates-folder.injectable";
import userResourceTemplatesFolderInjectable from "./user-templates-folder.injectable";

import type { LogFunction } from "@freelensapp/logger";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

const legacyFolder = "/some-home/.freelens/templates";
const folder = "/some-user-data/templates";

describe("the one-time copy of ~/.freelens/templates", () => {
  let di: DiContainer;
  let logInfo: Mock<LogFunction>;
  let logWarning: Mock<LogFunction>;

  const fs = () => di.inject(fsInjectable);
  const write = async (filePath: string, content: string) => {
    await fs().ensureDir(filePath.slice(0, filePath.lastIndexOf("/")));
    await fs().writeFile(filePath, content);
  };
  const read = (filePath: string) => fs().readFile(filePath, "utf-8");
  const exists = (filePath: string) => fs().pathExistsSync(filePath);
  const copyLegacyFolder = () => di.inject(copyLegacyUserResourceTemplatesFolderInjectable)();

  beforeEach(() => {
    di = getDiForUnitTesting();
    di.override(homeDirectoryPathInjectable, () => "/some-home");
    di.override(directoryForUserDataInjectable, () => "/some-user-data");

    logInfo = vi.fn<LogFunction>();
    logWarning = vi.fn<LogFunction>();
    di.override(logInfoInjectionToken, () => logInfo);
    di.override(logWarningInjectionToken, () => logWarning);
  });

  it("puts the templates folder in the user data directory", () => {
    expect(di.inject(userResourceTemplatesFolderInjectable)).toBe(folder);
  });

  describe("when only the old folder exists", () => {
    beforeEach(async () => {
      await write(`${legacyFolder}/deployment.yaml`, "kind: Deployment\n");
      await write(`${legacyFolder}/team/apps/service.yml`, "kind: Service\n");
      await copyLegacyFolder();
    });

    it("copies it with its subfolders", async () => {
      expect(await read(`${folder}/deployment.yaml`)).toBe("kind: Deployment\n");
      expect(await read(`${folder}/team/apps/service.yml`)).toBe("kind: Service\n");
    });

    it("leaves the old folder unchanged", async () => {
      expect(await fs().readdir(legacyFolder)).toEqual(["deployment.yaml", "team"]);
      expect(await read(`${legacyFolder}/deployment.yaml`)).toBe("kind: Deployment\n");
      expect(await read(`${legacyFolder}/team/apps/service.yml`)).toBe("kind: Service\n");
    });

    it("leaves no staging folder", () => {
      expect(exists(`${folder}.copying`)).toBe(false);
    });

    it("logs the copy once, at info", async () => {
      expect(logInfo).toHaveBeenCalledTimes(1);
      expect(logInfo).toHaveBeenCalledWith(expect.stringContaining(`${legacyFolder} to ${folder}`));

      await write(`${legacyFolder}/later.yaml`, "kind: Pod\n");
      await copyLegacyFolder();

      expect(logInfo).toHaveBeenCalledTimes(1);
      expect(exists(`${folder}/later.yaml`)).toBe(false);
    });
  });

  it("does not copy when the new folder exists", async () => {
    await write(`${legacyFolder}/deployment.yaml`, "kind: Deployment\n");
    await write(`${folder}/pod.yaml`, "kind: Pod\n");

    await copyLegacyFolder();

    expect(await fs().readdir(folder)).toEqual(["pod.yaml"]);
    expect(logInfo).not.toHaveBeenCalled();
  });

  it("does not copy when the new folder exists empty", async () => {
    await write(`${legacyFolder}/deployment.yaml`, "kind: Deployment\n");
    await fs().ensureDir(folder);

    await copyLegacyFolder();

    expect(await fs().readdir(folder)).toEqual([]);
  });

  it("creates nothing when neither folder exists", async () => {
    await copyLegacyFolder();

    expect(exists(folder)).toBe(false);
    expect(logInfo).not.toHaveBeenCalled();
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("removes the leftover of an interrupted copy before copying", async () => {
    await write(`${legacyFolder}/deployment.yaml`, "kind: Deployment\n");
    await write(`${folder}.copying/stale.yaml`, "kind: Stale\n");

    await copyLegacyFolder();

    expect(await fs().readdir(folder)).toEqual(["deployment.yaml"]);
    expect(exists(`${folder}.copying`)).toBe(false);
  });

  describe("when the copy fails halfway", () => {
    beforeEach(async () => {
      await write(`${legacyFolder}/deployment.yaml`, "kind: Deployment\n");
      await write(`${legacyFolder}/pod.yaml`, "kind: Pod\n");

      di.override(copyInjectable, () => async (_src, dest) => {
        await write(`${dest}/deployment.yaml`, "kind: Deployment\n");
        throw new Error("some-error");
      });

      await copyLegacyFolder();
    });

    it("logs the failure without throwing", () => {
      expect(logWarning).toHaveBeenCalledWith(
        expect.stringContaining("could not copy the templates"),
        expect.objectContaining({ message: "some-error" }),
      );
      expect(logInfo).not.toHaveBeenCalled();
    });

    it("leaves neither the new folder nor the staging folder", () => {
      expect(exists(folder)).toBe(false);
      expect(exists(`${folder}.copying`)).toBe(false);
    });

    it("leaves the old folder unchanged", async () => {
      expect(await fs().readdir(legacyFolder)).toEqual(["deployment.yaml", "pod.yaml"]);
    });
  });

  it("copies at the next attempt after a failed one", async () => {
    await write(`${legacyFolder}/deployment.yaml`, "kind: Deployment\n");
    let failing = true;

    di.override(copyInjectable, () => async (src, dest, options) => {
      if (failing) {
        throw new Error("some-error");
      }

      await fs().copy(src, dest, options);
    });

    await copyLegacyFolder();
    expect(exists(folder)).toBe(false);

    failing = false;
    await copyLegacyFolder();

    expect(await read(`${folder}/deployment.yaml`)).toBe("kind: Deployment\n");
  });
});
