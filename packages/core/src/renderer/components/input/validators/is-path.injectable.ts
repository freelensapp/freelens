/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { isExistingPath } from "../../../../features/path-kind/common/channel";
import requestPathKindInjectable from "../../../../features/path-kind/renderer/request-path-kind.injectable";
import { asyncInputValidator } from "../input_validators";

const isPathInjectable = getInjectable({
  id: "is-path",

  instantiate: (di) => {
    const requestPathKind = di.inject(requestPathKindInjectable);

    return asyncInputValidator({
      debounce: 100,
      condition: ({ type }) => type === "text",
      validate: async (value) => {
        if (!isExistingPath(await requestPathKind(value))) {
          throw new Error(`"${value}" is not a valid file path`);
        }
      },
    });
  },
});

export default isPathInjectable;
