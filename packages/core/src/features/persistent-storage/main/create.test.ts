/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loggerInjectionToken } from "@freelensapp/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import getConfigurationFileModelInjectable from "../../../main/get-configuration-file-model/get-configuration-file-model.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import createPersistentStorageInjectable from "./create.injectable";

import type { Logger } from "@freelensapp/logger";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mocked } from "vitest";

interface SomeStoreModel {
  value: string;
}

describe("creating persistent storage in main", () => {
  let di: DiContainer;
  let cwd: string;
  let filePath: string;
  let fromStore: ReturnType<typeof vi.fn<(data: Partial<SomeStoreModel>) => void>>;
  let loggerMock: Mocked<Logger>;

  const loadStorage = () =>
    di
      .inject(createPersistentStorageInjectable)<SomeStoreModel>({
        configName: "some-store",
        cwd,
        projectVersion: "1.0.0",
        defaults: { value: "default" },
        fromStore,
        toJSON: () => ({ value: "current" }),
      })
      .loadAndStartSyncing();

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "freelens-create-persistent-storage-"));
    filePath = path.join(cwd, "some-store.json");
    di = getDiForUnitTesting();
    di.unoverride(getConfigurationFileModelInjectable);
    di.permitSideEffects(getConfigurationFileModelInjectable);
    di.override(directoryForUserDataInjectable, () => cwd);
    fromStore = vi.fn();
    loggerMock = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      silly: vi.fn(),
    };
    di.override(loggerInjectionToken, () => loggerMock);
  });

  afterEach(() => {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it.each([
    ["empty", ""],
    ["invalid JSON", "{invalid"],
  ])("recovers when the store file is %s", (_description, contents) => {
    fs.writeFileSync(filePath, contents);

    expect(loadStorage).not.toThrow();
    expect(fromStore).toHaveBeenCalledWith({ value: "default" });

    const backupFiles = fs.readdirSync(cwd).filter((name) => name.startsWith("some-store.json.broken-"));

    expect(backupFiles).toHaveLength(1);
    const backupPath = path.join(cwd, backupFiles[0]);

    expect(fs.readFileSync(backupPath, "utf-8")).toBe(contents);
    expect(loggerMock.warn).toHaveBeenCalledOnce();
    expect(loggerMock.warn).toHaveBeenCalledWith(expect.stringContaining(filePath));
    expect(loggerMock.warn).toHaveBeenCalledWith(expect.stringContaining(backupPath));
  });

  it("loads a valid store file without backing it up", () => {
    fs.writeFileSync(filePath, JSON.stringify({ value: "from-file" }));

    expect(loadStorage).not.toThrow();
    expect(fromStore).toHaveBeenCalledWith({ value: "from-file" });
    expect(fs.readdirSync(cwd).filter((name) => name.startsWith("some-store.json.broken-"))).toEqual([]);
    expect(loggerMock.warn).not.toHaveBeenCalled();
  });
});
