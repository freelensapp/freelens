/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { parseVersionDirectoryName } from "../common/version-directory";

/**
 * The tarball the renderer names, resolved, when it is a file name directly in
 * the downloads directory of the installer; `undefined` for any other path.
 *
 * Main unpacks and reads only what the installer downloaded, so that the
 * channels cannot be used to open an archive anywhere else.
 */
export function downloadedTarballOf(downloadsDirectory: string, tarball: string): string | undefined {
  if (!path.isAbsolute(tarball)) {
    return undefined;
  }

  const resolved = path.resolve(tarball);

  return path.dirname(resolved) === path.resolve(downloadsDirectory) ? resolved : undefined;
}

/**
 * The build directory the renderer names, resolved, when it is
 * `<extensionsRoot>/<sanitized-name>/<version>-<digest>`; `undefined` for any
 * other path.
 *
 * Main writes only where the installer puts a build, so that the channel
 * cannot be used to replace a directory anywhere else.
 */
export function buildDirectoryOf(extensionsRoot: string, destination: string): string | undefined {
  if (!path.isAbsolute(destination)) {
    return undefined;
  }

  const resolved = path.resolve(destination);
  const relativePath = path.relative(path.resolve(extensionsRoot), resolved);

  if (!relativePath || path.isAbsolute(relativePath)) {
    return undefined;
  }

  const segments = relativePath.split(path.sep);
  const [nameDirectory, versionDirectory] = segments;

  if (
    segments.length !== 2 ||
    !nameDirectory ||
    !versionDirectory ||
    nameDirectory === ".." ||
    !parseVersionDirectoryName(versionDirectory)
  ) {
    return undefined;
  }

  return resolved;
}

/**
 * The message a failure shows to the user, as the installer in the renderer
 * took it from the error before the work moved to main.
 */
export function messageOfError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
