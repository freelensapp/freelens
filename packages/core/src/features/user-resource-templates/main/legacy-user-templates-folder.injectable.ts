/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import homeDirectoryPathInjectable from "../../../common/os/home-directory-path.injectable";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";

/**
 * `~/.freelens/templates`, where the templates were before they moved to the user data directory.
 * It is only read, by the one-time copy into the new folder.
 */
const legacyUserResourceTemplatesFolderInjectable = getInjectable({
  id: "legacy-user-resource-templates-folder",
  instantiate: (di) => di.inject(joinPathsInjectable)(di.inject(homeDirectoryPathInjectable), ".freelens", "templates"),
});

export default legacyUserResourceTemplatesFolderInjectable;
