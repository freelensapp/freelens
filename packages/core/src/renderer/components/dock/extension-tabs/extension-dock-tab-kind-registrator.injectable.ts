/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { extensionRegistratorInjectionToken } from "../../../../extensions/extension-loader/extension-registrator-injection-token";
import extensionShouldBeEnabledForClusterFrameInjectable from "../../../extension-loader/extension-should-be-enabled-for-cluster-frame.injectable";
import guardExtensionComponentsInjectable from "../../../extension-loader/guard-extension-components.injectable";
import { extensionDockTabKindInjectionToken } from "./extension-dock-tab-kind-injection-token";

import type { ExtensionRegistrator } from "../../../../extensions/extension-loader/extension-registrator-injection-token";
import type { LensRendererExtension } from "../../../../extensions/lens-renderer-extension";

const extensionDockTabKindRegistratorInjectable = getInjectable({
  id: "extension-dock-tab-kind-registrator",

  instantiate: (di): ExtensionRegistrator => {
    const guardExtensionComponents = di.inject(guardExtensionComponentsInjectable);

    return (ext) => {
      const extension = ext as LensRendererExtension;
      const guard = guardExtensionComponents(extension, "dockTabs");
      const isEnabled = di.inject(extensionShouldBeEnabledForClusterFrameInjectable, extension);

      return extension.dockTabs.map((registration) => {
        const { Content, Icon } = registration.components;
        const components = {
          Content: guard.component(Content, { fallback: "view" }),
          Icon: Icon && guard.component(Icon, { fallback: "nothing" }),
        };

        const enabled = computed(() => isEnabled.value.get() && (registration.enabled?.get() ?? true));

        return getInjectable({
          id: `dock-tab-kind-${registration.id}-for-extension-${extension.sanitizedExtensionId}`,

          instantiate: () => ({
            ...registration,
            components,
            extensionId: extension.sanitizedExtensionId,
            extensionName: extension.name,
            enabled,
          }),

          injectionToken: extensionDockTabKindInjectionToken,
        });
      });
    };
  },

  injectionToken: extensionRegistratorInjectionToken,
});

export default extensionDockTabKindRegistratorInjectable;
