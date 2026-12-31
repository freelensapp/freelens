/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The path functions of the platform, which the caller takes from
 * `getRelativePathInjectable` and `joinPathsInjectable`, so that this module
 * imports nothing of Node and serves both processes.
 */
export interface ManagedDirectoryPaths {
  getRelativePath: (from: string, to: string) => string;
  joinPaths: (...paths: string[]) => string;
}

/**
 * Whether a path `getRelativePath` answered with is absolute. It is only on
 * Windows, for a path on another drive (`D:\…`) or a share (`\\server\…`):
 * there is no relative path to it.
 */
const absolutePathPattern = /^(?:[a-zA-Z]:|[\\/])/;

/**
 * The `<extensionsRoot>/<directory>` an install belongs to, or `undefined` when
 * the path is outside the root.
 *
 * Every decision to delete goes through this: an install whose path is outside
 * the managed root was registered in place, and is not ours to remove.
 */
export function managedDirectoryOf(
  extensionsRoot: string,
  installPath: string,
  { getRelativePath, joinPaths }: ManagedDirectoryPaths,
): string | undefined {
  const relativePath = getRelativePath(extensionsRoot, installPath);

  if (!relativePath || relativePath.startsWith("..") || absolutePathPattern.test(relativePath)) {
    return undefined;
  }

  const [directoryName] = relativePath.split(/[\\/]/);

  return directoryName ? joinPaths(extensionsRoot, directoryName) : undefined;
}
