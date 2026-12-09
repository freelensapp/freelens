/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getOrInsert } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import getDirnameOfPathInjectable from "../../../common/path/get-dirname.injectable";
import getRelativePathInjectable from "../../../common/path/get-relative-path.injectable";
import parsePathInjectable from "../../../common/path/parse.injectable";
import userResourceTemplateFilesInjectable from "./user-template-files.injectable";
import userResourceTemplatesFolderInjectable from "./user-templates-folder.injectable";

import type { RawTemplate, RawTemplates } from "../common/channels";

/**
 * The templates grouped by the folder they are in, relative to the templates folder, and labelled
 * with their file names without the extension. The templates directly in the folder are the group
 * "ungrouped".
 */
const groupedUserResourceTemplatesInjectable = getInjectable({
  id: "grouped-user-resource-templates",
  instantiate: (di) => {
    const files = di.inject(userResourceTemplateFilesInjectable);
    const userTemplatesFolder = di.inject(userResourceTemplatesFolderInjectable);
    const getRelativePath = di.inject(getRelativePathInjectable);
    const getDirnameOfPath = di.inject(getDirnameOfPathInjectable);
    const parsePath = di.inject(parsePathInjectable);

    return computed((): RawTemplates[] => {
      const res = new Map<string, RawTemplate[]>();

      for (const [filePath, value] of files) {
        const rawRelative = getDirnameOfPath(getRelativePath(userTemplatesFolder, filePath));
        const title = rawRelative === "." ? "ungrouped" : rawRelative;

        getOrInsert(res, title, []).push({
          label: parsePath(filePath).name,
          value,
        });
      }

      return Array.from(res.entries(), ([label, options]) => ({
        label,
        options,
      }));
    });
  },
});

export default groupedUserResourceTemplatesInjectable;
