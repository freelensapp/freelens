/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import lensCreateResourceTemplatesInjectable from "./lens-templates.injectable";
import userCreateResourceTemplatesInjectable from "./user-templates.injectable";

import type { GroupBase } from "react-select";

import type { RawTemplate } from "../../../../features/user-resource-templates/common/channels";

export type { RawTemplate, RawTemplates } from "../../../../features/user-resource-templates/common/channels";

const createResourceTemplatesInjectable = getInjectable({
  id: "create-resource-templates",

  instantiate: (di) => {
    const lensResourceTemplates = di.inject(lensCreateResourceTemplatesInjectable);
    const userResourceTemplates = di.inject(userCreateResourceTemplatesInjectable);

    return computed((): GroupBase<RawTemplate>[] => [...userResourceTemplates.get(), lensResourceTemplates]);
  },
});

export default createResourceTemplatesInjectable;
