/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import getBasenameOfPathInjectable from "../../common/path/get-basename.injectable";
import joinPathsInjectable from "../../common/path/join-paths.injectable";
import { posix, win32 } from "../../common/path/node-path-copy";
import parsePathInjectable from "../../common/path/parse.injectable";
import { pathImplementationInjectionToken } from "../../common/path/path-implementation-injection-token";
import fileSystemSeparatorInjectable from "../../common/path/separator.injectable";
import platformInjectable from "../../common/vars/platform.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";

import type { DiContainer } from "@ogre-tools/injectable";

describe("the path implementation of the renderer", () => {
  let di: DiContainer;

  beforeEach(() => {
    di = getDiForUnitTesting();
  });

  it.each([
    ["win32", win32],
    ["darwin", posix],
    ["linux", posix],
  ] as const)("on %s is the matching variant of the copy of Node's path", (platform, expected) => {
    di.override(platformInjectable, () => platform);

    expect(di.inject(pathImplementationInjectionToken)).toBe(expected);
  });

  describe("given the path injectables are not overridden", () => {
    beforeEach(() => {
      di.unoverride(joinPathsInjectable);
      di.unoverride(getBasenameOfPathInjectable);
      di.unoverride(parsePathInjectable);
      di.unoverride(fileSystemSeparatorInjectable);
    });

    it("on win32 they work as path.win32 does", () => {
      di.override(platformInjectable, () => "win32");

      expect(di.inject(fileSystemSeparatorInjectable)).toBe("\\");
      expect(di.inject(joinPathsInjectable)("C:\\Users\\me", "extension-store", "@scope/name")).toBe(
        "C:\\Users\\me\\extension-store\\@scope\\name",
      );
      expect(di.inject(getBasenameOfPathInjectable)("C:\\extensions\\some\\1.2.3-abcd1234")).toBe("1.2.3-abcd1234");
      expect(di.inject(parsePathInjectable)("C:\\templates\\foo.yaml")).toEqual({
        root: "C:\\",
        dir: "C:\\templates",
        base: "foo.yaml",
        ext: ".yaml",
        name: "foo",
      });
    });

    it("on linux they work as path.posix does", () => {
      di.override(platformInjectable, () => "linux");

      expect(di.inject(fileSystemSeparatorInjectable)).toBe("/");
      expect(di.inject(joinPathsInjectable)("/home/me", "extension-store", "@scope/name")).toBe(
        "/home/me/extension-store/@scope/name",
      );
      expect(di.inject(getBasenameOfPathInjectable)("C:\\extensions\\some")).toBe("C:\\extensions\\some");
      expect(di.inject(parsePathInjectable)("../templates/foo.yaml")).toEqual({
        root: "",
        dir: "../templates",
        base: "foo.yaml",
        ext: ".yaml",
        name: "foo",
      });
    });
  });
});
