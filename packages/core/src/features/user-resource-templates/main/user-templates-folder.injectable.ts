/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";

/**
 * `<userData>/templates`, the folder of the user's resource templates.
 */
const userResourceTemplatesFolderInjectable = getInjectable({
  id: "user-resource-templates-folder",
  instantiate: (di) => di.inject(joinPathsInjectable)(di.inject(directoryForUserDataInjectable), "templates"),
});

export default userResourceTemplatesFolderInjectable;
