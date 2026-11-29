/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { buildURL } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import extensionsRouteInjectable from "../../../front-end-routing/routes/extensions/extensions-route.injectable";
import { GeneralEntity } from "../../index";
import { generalCatalogEntityInjectionToken } from "../general-catalog-entity-injection-token";

/**
 * Being a normal entity, this can also be pinned to the hotbar. Without a tab
 * in its path, the page opens on the tab it was left on.
 */
const extensionsCatalogEntityInjectable = getInjectable({
  id: "general-catalog-entity-for-extensions",

  instantiate: (di) => {
    const route = di.inject(extensionsRouteInjectable);
    const url = buildURL(route.path);

    return new GeneralEntity({
      metadata: {
        uid: "extensions-page-entity",
        name: "Extensions",
        source: "app",
        labels: {},
      },
      spec: {
        path: url,
        icon: {
          material: "extension",
          background: "var(--primary)",
        },
      },
      status: {
        phase: "active",
      },
    });
  },

  injectionToken: generalCatalogEntityInjectionToken,
});

export default extensionsCatalogEntityInjectable;
