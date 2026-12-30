/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { extensionRegistratorInjectionToken } from "../../../extensions/extension-loader/extension-registrator-injection-token";
import extensionShouldBeEnabledForClusterFrameInjectable from "../../extension-loader/extension-should-be-enabled-for-cluster-frame.injectable";
import { describeCustomResourcesField } from "../custom-resource-definitions/custom-resource-registration";
import { extensionResourceMapInjectionToken } from "./extension-resource-map-injection-token";
import { checkResourceMapRegistration } from "./registration";

import type { LensRendererExtension } from "../../../extensions/lens-renderer-extension";
import type { ExtensionResourceMap } from "./extension-resource-map-injection-token";

const extensionResourceMapRegistratorInjectable = getInjectable({
  id: "extension-resource-map-registrator",

  instantiate: (di) => {
    const logger = di.inject(loggerInjectionToken);

    return (ext) => {
      const extension = ext as LensRendererExtension;
      const enabledForCluster = di.inject(extensionShouldBeEnabledForClusterFrameInjectable, extension);
      const enabled = computed(() => enabledForCluster.value.get());
      const registrations: unknown = extension.resourceMaps;

      if (!Array.isArray(registrations)) {
        logger.error(
          `[EXTENSIONS]: ${extension.name}: resourceMaps is rejected: it is not an array but ${describeCustomResourcesField(
            registrations,
          )}`,
        );

        return [];
      }

      return registrations.flatMap((registration: unknown, index) => {
        try {
          checkResourceMapRegistration(registration);
        } catch (error) {
          logger.error(
            `[EXTENSIONS]: ${extension.name}: resourceMaps[${index}] is rejected: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );

          return [];
        }

        const { maps, kinds } = registration;

        return getInjectable({
          id: `extension-resource-map-from-${extension.sanitizedExtensionId}-${index}`,
          instantiate: (): ExtensionResourceMap => ({ maps: [...maps], kinds: [...kinds], enabled }),
          injectionToken: extensionResourceMapInjectionToken,
        });
      });
    };
  },

  injectionToken: extensionRegistratorInjectionToken,
});

export default extensionResourceMapRegistratorInjectable;
