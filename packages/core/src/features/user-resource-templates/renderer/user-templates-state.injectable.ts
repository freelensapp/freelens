/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { observable } from "mobx";

import type { RawTemplates } from "../common/channels";

/**
 * The grouped templates of the user's templates folder, as the main process last sent them.
 */
const userResourceTemplatesStateInjectable = getInjectable({
  id: "user-resource-templates-state",
  instantiate: () => observable.box<RawTemplates[]>([], { deep: false }),
});

export default userResourceTemplatesStateInjectable;
