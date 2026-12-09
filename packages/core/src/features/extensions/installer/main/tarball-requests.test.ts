/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildDirectoryOf, downloadedTarballOf } from "./tarball-requests";

const downloads = path.resolve("/tmp/lens-extensions");
const root = path.resolve("/data/extensions");

describe("downloadedTarballOf", () => {
  it("accepts a file directly in the downloads directory", () => {
    expect(downloadedTarballOf(downloads, path.join(downloads, "my-extension-0.1.0.tgz"))).toBe(
      path.join(downloads, "my-extension-0.1.0.tgz"),
    );
  });

  it.each([
    ["a relative path", "my-extension-0.1.0.tgz"],
    ["the downloads directory itself", downloads],
    ["a file in a subdirectory", path.join(downloads, "nested", "my-extension-0.1.0.tgz")],
    ["a path that climbs out", path.join(downloads, "..", "my-extension-0.1.0.tgz")],
    ["a file elsewhere", path.resolve("/home/user/my-extension-0.1.0.tgz")],
  ])("refuses %s", (_name, tarball) => {
    expect(downloadedTarballOf(downloads, tarball)).toBeUndefined();
  });
});

describe("buildDirectoryOf", () => {
  it("accepts <root>/<name>/<version>-<digest>", () => {
    expect(buildDirectoryOf(root, path.join(root, "my-extension", "0.1.0-0123abcd"))).toBe(
      path.join(root, "my-extension", "0.1.0-0123abcd"),
    );
  });

  it.each([
    ["a relative path", path.join("my-extension", "0.1.0-0123abcd")],
    ["the root itself", root],
    ["a directory of a name", path.join(root, "my-extension")],
    ["a directory that is not a version", path.join(root, "my-extension", "0.1.0")],
    ["a directory below a build", path.join(root, "my-extension", "0.1.0-0123abcd", "dist")],
    ["a path that climbs out", path.join(root, "..", "0.1.0-0123abcd")],
    ["a directory elsewhere", path.resolve("/home/user/my-extension/0.1.0-0123abcd")],
  ])("refuses %s", (_name, destination) => {
    expect(buildDirectoryOf(root, destination)).toBeUndefined();
  });
});
