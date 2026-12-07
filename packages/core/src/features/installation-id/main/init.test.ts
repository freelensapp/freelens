/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import readFileInjectable from "../../../common/fs/read-file.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import { installationIdInitializable } from "../common/token";
import { installationIdInitializationInjectable } from "./init.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

describe("the installation id", () => {
  let di: DiContainer;
  let files: Map<string, string>;
  const writeFile = vi.fn();

  const initialize = async () => {
    di = getDiForUnitTesting();
    di.override(directoryForUserDataInjectable, () => "/user-data");
    di.override(readFileInjectable, () => async (path: string) => {
      const content = files.get(path);

      if (content === undefined) throw new Error("ENOENT");

      return content;
    });
    di.override(writeFileInjectable, () => writeFile);
    await di.inject(installationIdInitializationInjectable).run();

    return di.inject(installationIdInitializable.stateToken);
  };

  beforeEach(() => {
    files = new Map();
    writeFile.mockReset();
    writeFile.mockImplementation(async (path: string, content: string) => void files.set(path, content));
  });

  it("is a random UUID kept in the user data", async () => {
    const id = await initialize();

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(writeFile).toHaveBeenCalledWith("/user-data/installation-id", `${id}\n`);
  });

  it("stays the same after a restart", async () => {
    const first = await initialize();
    const second = await initialize();

    expect(second).toBe(first);
    expect(writeFile).toHaveBeenCalledOnce();
  });

  it("is replaced when the file holds something else", async () => {
    files.set("/user-data/installation-id", "not an id\n");

    const id = await initialize();

    expect(id).not.toBe("not an id");
    expect(writeFile).toHaveBeenCalledOnce();
  });

  it("still exists for this run when it cannot be written", async () => {
    writeFile.mockRejectedValue(new Error("EACCES"));

    await expect(initialize()).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });
});
