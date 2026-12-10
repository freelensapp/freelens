/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { describe, expect, it } from "vitest";
import { managedDirectoryOf } from "./managed-directory";

const root = "/user-data/extensions";
const posixPaths = { getRelativePath: path.posix.relative, joinPaths: path.posix.join };
const windowsPaths = { getRelativePath: path.win32.relative, joinPaths: path.win32.join };

describe("managedDirectoryOf", () => {
  it("is the directory holding every build of one extension", () => {
    expect(managedDirectoryOf(root, `${root}/my-extension/1.0.0-0f1e2d3c`, posixPaths)).toBe(`${root}/my-extension`);
  });

  it("is the directory itself for an unpacked extension placed straight into the root", () => {
    expect(managedDirectoryOf(root, `${root}/my-extension`, posixPaths)).toBe(`${root}/my-extension`);
  });

  it("is nothing for a path outside the root, which must never be deleted", () => {
    expect(managedDirectoryOf(root, "/home/someone/src/my-extension", posixPaths)).toBeUndefined();
  });

  it("is nothing for the root itself", () => {
    expect(managedDirectoryOf(root, root, posixPaths)).toBeUndefined();
  });

  it("is not fooled by a sibling directory sharing the root's prefix", () => {
    expect(managedDirectoryOf(root, "/user-data/extensions-backup/my-extension", posixPaths)).toBeUndefined();
  });

  it("is not fooled by a path escaping through the root", () => {
    expect(managedDirectoryOf(root, `${root}/../../etc/passwd`, posixPaths)).toBeUndefined();
  });

  describe("on Windows", () => {
    const windowsRoot = "C:\\Users\\someone\\AppData\\Roaming\\Freelens\\extensions";

    it("is the directory holding every build of one extension", () => {
      expect(managedDirectoryOf(windowsRoot, `${windowsRoot}\\my-extension\\1.0.0-0f1e2d3c`, windowsPaths)).toBe(
        `${windowsRoot}\\my-extension`,
      );
    });

    it("is nothing for a path on another drive, to which there is no relative path", () => {
      expect(managedDirectoryOf(windowsRoot, "D:\\src\\my-extension", windowsPaths)).toBeUndefined();
    });

    it("is nothing for a path on a share", () => {
      expect(managedDirectoryOf(windowsRoot, "\\\\server\\share\\my-extension", windowsPaths)).toBeUndefined();
    });
  });
});
