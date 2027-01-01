/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { sanitizeExtensionName } from "../../../../extensions/lens-extension";
import { managedDirectoryOf } from "../common/managed-directory";
import { versionDirectoryName } from "../common/version-directory";
import { buildDirectoryOf } from "./tarball-requests";

import type { InstalledExtensionEntry } from "../common/installed-extensions";

const nodePaths = { getRelativePath: path.relative, joinPaths: path.join };

/**
 * Why main refuses to activate the entry the renderer asks it to, or
 * `undefined` when the entry is one the installer activates:
 *
 * - a build the installer unpacked, from a registry, a URL or a file: its
 *   path is `<extensionsRoot>/<sanitized-name>/<version>-<digest>`, exactly
 *   as `buildDirectoryOf` gives it, and made of the name, the version and the
 *   digest of the entry, so that one extension cannot be recorded as the
 *   build of another, nor make main remove the build of another;
 * - a directory the user registers in place: its path is the absolute path it
 *   is registered from, and is outside the extensions root, which holds only
 *   the builds the installer manages.
 *
 * Activating a build removes the build it replaces when that one is in the
 * extensions root, so the rule keeps the channel from recording an entry the
 * installer would never make. What is removed is still decided by
 * `managedDirectoryOf` alone.
 */
export function activationRefusalOf(extensionsRoot: string, entry: InstalledExtensionEntry): string | undefined {
  const { source } = entry;

  if (source?.kind === "directory") {
    if (!path.isAbsolute(entry.path) || source.path !== entry.path) {
      return `${entry.path} is not the absolute path of the directory the extension is registered from`;
    }

    if (managedDirectoryOf(extensionsRoot, entry.path, nodePaths)) {
      return `${entry.path} is in the extensions root, which holds only installed builds`;
    }

    return undefined;
  }

  if (!source || buildDirectoryOf(extensionsRoot, entry.path) !== entry.path) {
    return `${entry.path} is not a build directory of an extension`;
  }

  const expectedPath =
    entry.version && entry.digest
      ? path.join(
          path.resolve(extensionsRoot),
          sanitizeExtensionName(entry.name),
          versionDirectoryName(entry.version, entry.digest),
        )
      : undefined;

  if (entry.path !== expectedPath) {
    return `${entry.path} is not the build directory of ${entry.name} ${entry.version ?? ""}`.trimEnd();
  }

  return undefined;
}
