/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import extensionsRouteInjectable, {
  isExtensionsTab,
} from "../../../common/front-end-routing/routes/extensions/extensions-route.injectable";
import routePathParametersInjectable from "../../routes/route-path-parameters.injectable";

/**
 * The tab the path names, or `undefined` for `/extensions` alone and for a
 * segment that is no tab.
 */
const extensionsTabOfRouteInjectable = getInjectable({
  id: "extensions-tab-of-route",

  instantiate: (di) => {
    const pathParameters = di.inject(routePathParametersInjectable, di.inject(extensionsRouteInjectable));

    return computed(() => {
      const { tab } = pathParameters.get();

      return isExtensionsTab(tab) ? tab : undefined;
    });
  },
});

export default extensionsTabOfRouteInjectable;
