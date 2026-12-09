/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getGlobalOverride } from "@freelensapp/test-utils";
import watchUserResourceTemplatesFolderInjectable from "./watch-user-templates-folder.injectable";

export default getGlobalOverride(watchUserResourceTemplatesFolderInjectable, () => () => {});
