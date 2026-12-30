/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { getInjectable } from "@ogre-tools/injectable";
import fse from "fs-extra";
import { manifestFilename, validateExtensionManifest } from "../common/manifest";
import { messageOfError } from "./tarball-requests";

import type { Result } from "@freelensapp/utilities";

import type { LensExtensionManifest } from "../../../../extensions/installed-extension";

export type ReadExtensionDirectoryManifest = (directory: string) => Promise<Result<LensExtensionManifest, string>>;

/**
 * Read and validate `package.json` of a directory the user registers as an
 * extension in place. A failure is the message the installer showed before
 * the read moved to main: the error of `fs-extra` reading the file, or the
 * first check of the manifest that fails.
 *
 * The directory is any the user picked. A relative path resolves against the
 * working directory of main.
 */
const readExtensionDirectoryManifestInjectable = getInjectable({
  id: "read-extension-directory-manifest",
  instantiate: (): ReadExtensionDirectoryManifest => async (directory) => {
    if (typeof directory !== "string") {
      return { callWasSuccessful: false, error: "The path is not a string." };
    }

    try {
      const manifest = await fse.readJson(path.join(directory, manifestFilename));

      return { callWasSuccessful: true, response: validateExtensionManifest(manifest) };
    } catch (error) {
      return { callWasSuccessful: false, error: messageOfError(error) };
    }
  },
});

export default readExtensionDirectoryManifestInjectable;
