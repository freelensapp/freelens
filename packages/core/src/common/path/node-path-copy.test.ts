/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { describe, expect, it } from "vitest";
import { posix, win32 } from "./node-path-copy";

const variants = [
  { name: "posix", copy: posix, node: path.posix },
  { name: "win32", copy: win32, node: path.win32 },
] as const;

/**
 * Each path is run through every function of both variants, so that a
 * Windows path is also checked by the POSIX variant and the other way round.
 */
const paths = [
  // empty, `.` and `..`
  "",
  ".",
  "..",
  "...",
  "./",
  "../",
  "./a",
  "a/.",
  "a/./b",
  ".bashrc",
  "a..b",
  "file.tar.gz",
  "file.",
  // POSIX roots and `..` past the root
  "/",
  "//",
  "///",
  "/a/b/c",
  "/a/b/c.txt",
  "/../a",
  "/a/../../b",
  "a/../../b",
  "../../a",
  // trailing separators and empty segments
  "/a/b/",
  "/a/b//",
  "a//b",
  "a///b/",
  "a\\b\\",
  // drive letters and drive-relative paths
  "C:",
  "C:\\",
  "C:/",
  "c:\\Users\\me",
  "C:\\Users\\me\\file.txt",
  "C:foo",
  "C:foo\\bar.js",
  "C:..\\x",
  "C:\\..\\..\\x",
  "C:\\a\\",
  "C:\\a\\\\b",
  "C:a:b",
  "1:\\x",
  // UNC roots and device roots
  "\\\\server\\share",
  "\\\\server\\share\\",
  "\\\\server\\share\\dir\\file.txt",
  "\\\\server\\share\\..\\..\\x",
  "\\\\server",
  "\\\\server\\",
  "//server/share/x",
  "\\\\?\\C:\\x\\y",
  "\\\\.\\PHYSICALDRIVE0",
  "\\\\?\\COM1:\\x",
  // mixed separators
  "C:\\a/b\\c",
  "/a\\b/c",
  "\\a/b",
  "a\\b/../c",
  // reserved names and colons
  "CON:",
  "COM1:foo",
  "lpt1:\\x",
  "a:b",
  "a/b:c",
  "x:\\y:z",
  // scoped store names
  "@scope/name",
  "extension-store/@scope/name",
  "C:\\Users\\me\\AppData\\Roaming\\Freelens\\extension-store\\@scope\\name",
];

const joins: string[][] = [
  [],
  [""],
  ["", ""],
  ["."],
  [".", "."],
  ["a", "", "b"],
  ["a", ".", "b"],
  ["a/", "/b"],
  ["a\\", "\\b"],
  ["/", ".."],
  ["/a", "..", "..", "b"],
  ["a/b", "../../.."],
  ["/a/", "b/"],
  ["a", "b/"],
  ["", "/a"],
  ["//", "a"],
  ["///a", "b"],
  ["\\\\\\a", "b"],
  ["//server", "share"],
  ["\\\\server", "share"],
  ["\\\\server\\share", "dir", "file.txt"],
  ["\\\\server\\share", "..", "x"],
  ["\\\\", "server", "share"],
  ["C:", "foo"],
  ["C:", "\\foo"],
  ["C:\\", "..", ".."],
  ["C:\\a", "D:\\b"],
  ["c:/a", "b\\c"],
  ["C:", ""],
  ["x", "C:"],
  ["x", "C:", "y"],
  ["CON:", "x"],
  ["a", "COM1:b"],
  ["a:", "b"],
  // a scoped store name under the user data directory of each platform
  ["/home/me/.config/Freelens", "extension-store", "@scope/name"],
  ["/Users/me/Library/Application Support/Freelens", "extension-store", "@scope/name"],
  ["C:\\Users\\me\\AppData\\Roaming\\Freelens", "extension-store", "@scope/name"],
  ["\\\\server\\profiles\\me\\AppData\\Roaming\\Freelens", "extension-store", "@scope/name"],
  ["C:\\Users\\me\\AppData\\Roaming\\Freelens", "extension-store", "@scope/../name"],
  ["C:\\Users\\me\\AppData\\Roaming\\Freelens", "extensions", "some-extension", "1.2.3-abcd1234"],
];

const suffixes = ["", ".txt", "txt", ".js", "b.js", "name", "a", "file.tar.gz", "/", "\\"];

describe.each(variants)("the copy of path.$name", ({ name, copy, node }) => {
  it(`has the separator of path.${name}`, () => {
    expect(copy.sep).toBe(node.sep);
  });

  it.each(paths)(`normalizes %j as path.${name} does`, (input) => {
    expect(copy.normalize(input)).toBe(node.normalize(input));
  });

  it.each(paths)(`parses %j as path.${name} does`, (input) => {
    expect(copy.parse(input)).toEqual(node.parse(input));
  });

  it.each(paths)(`takes the basename of %j as path.${name} does`, (input) => {
    expect(copy.basename(input)).toBe(node.basename(input));
  });

  it(`takes the basename of every path without every suffix as path.${name} does`, () => {
    const differences = paths.flatMap((input) =>
      suffixes
        .map((suffix) => ({ input, suffix, copy: copy.basename(input, suffix), node: node.basename(input, suffix) }))
        .filter((result) => result.copy !== result.node),
    );

    expect(differences).toEqual([]);
  });

  it.each(joins.map((args) => [args]))(`joins %j as path.${name} does`, (args) => {
    expect(copy.join(...args)).toBe(node.join(...args));
  });

  it(`joins every two paths as path.${name} does`, () => {
    const differences = paths.flatMap((first) =>
      paths
        .map((second) => ({ first, second, copy: copy.join(first, second), node: node.join(first, second) }))
        .filter((result) => result.copy !== result.node),
    );

    expect(differences).toEqual([]);
  });

  it.each([
    ["join", () => copy.join("a", 1 as unknown as string), () => node.join("a", 1 as unknown as string)],
    ["normalize", () => copy.normalize(null as unknown as string), () => node.normalize(null as unknown as string)],
    ["basename", () => copy.basename({} as unknown as string), () => node.basename({} as unknown as string)],
    [
      "basename with a suffix",
      () => copy.basename("a", 1 as unknown as string),
      () => node.basename("a", 1 as unknown as string),
    ],
    ["parse", () => copy.parse(undefined as unknown as string), () => node.parse(undefined as unknown as string)],
  ])(`refuses an argument that is not a string to %s as path.${name} does`, (_, ofCopy, ofNode) => {
    expect(ofNode).toThrow(expect.objectContaining({ name: "TypeError", code: "ERR_INVALID_ARG_TYPE" }));
    expect(ofCopy).toThrow(expect.objectContaining({ name: "TypeError", code: "ERR_INVALID_ARG_TYPE" }));
  });
});

describe("the copy of path on the user data directory of each platform", () => {
  it.each([
    [posix, "/home/me/.config/Freelens", "/home/me/.config/Freelens/extension-store/@scope/name"],
    [
      win32,
      "C:\\Users\\me\\AppData\\Roaming\\Freelens",
      "C:\\Users\\me\\AppData\\Roaming\\Freelens\\extension-store\\@scope\\name",
    ],
    [
      win32,
      "\\\\server\\profiles\\me\\AppData\\Roaming\\Freelens",
      "\\\\server\\profiles\\me\\AppData\\Roaming\\Freelens\\extension-store\\@scope\\name",
    ],
  ])("joins a scoped store name under %#", (copy, userData, expected) => {
    expect(copy.join(userData, "extension-store", "@scope/name")).toBe(expected);
  });
});
