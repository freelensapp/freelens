/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import createPageParamInjectable from "../../navigation/create-page-param.injectable";

/**
 * The active network view (`?view=map`) lives in the URL, like the table
 * sort, so a link or an agent can open the exact same view again. Absent
 * the parameter, pages render the legacy list.
 */
const networkViewModeUrlParamInjectable = getInjectable({
  id: "network-view-mode-url-param",
  instantiate: (di) => {
    const createPageParam = di.inject(createPageParamInjectable);

    return createPageParam({
      name: "view",
      defaultValue: "list",
    });
  },
});

export default networkViewModeUrlParamInjectable;
