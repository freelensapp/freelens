/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getRandomIdInjectionToken } from "@freelensapp/random";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { extensionRegistratorInjectionToken } from "../../../extensions/extension-loader/extension-registrator-injection-token";
import extensionShouldBeEnabledForClusterFrameInjectable from "../../extension-loader/extension-should-be-enabled-for-cluster-frame.injectable";
import { extensionResourceMapInjectionToken } from "./extension-resource-map-injection-token";
import { resourceMapSections } from "./registration";

import type { LensRendererExtension } from "../../../extensions/lens-renderer-extension";
import type { ExtensionResourceMap } from "./extension-resource-map-injection-token";
import type { ResourceMapRegistration } from "./registration";

const problemOf = (registration: Partial<ResourceMapRegistration> | undefined) => {
  if (!Array.isArray(registration?.maps) || !Array.isArray(registration.kinds)) {
    return '"maps" and "kinds" have to be arrays';
  }

  const unknown = registration.maps.find((map) => !resourceMapSections.includes(map));

  if (unknown !== undefined) return `there is no map "${unknown}"`;
  if (registration.kinds.some((ref) => !ref?.kind || !ref.apiVersion)) {
    return 'an entry of "kinds" has no "kind" or "apiVersion"';
  }

  return undefined;
};

const extensionResourceMapRegistratorInjectable = getInjectable({
  id: "extension-resource-map-registrator",

  instantiate: (di) => {
    const logger = di.inject(loggerInjectionToken);
    const getRandomId = di.inject(getRandomIdInjectionToken);

    return (ext) => {
      const extension = ext as LensRendererExtension;
      const enabledForCluster = di.inject(extensionShouldBeEnabledForClusterFrameInjectable, extension);
      const enabled = computed(() => enabledForCluster.value.get());

      return (extension.resourceMaps ?? []).flatMap((registration, index) => {
        const problem = problemOf(registration);

        if (problem) {
          logger.error(`[EXTENSIONS]: ${extension.name}: resourceMaps[${index}] is rejected: ${problem}`);

          return [];
        }

        return getInjectable({
          id: `extension-resource-map-from-${extension.sanitizedExtensionId}-${getRandomId()}`,

          instantiate: (): ExtensionResourceMap => ({
            maps: registration.maps,
            kinds: registration.kinds,
            enabled,
          }),

          injectionToken: extensionResourceMapInjectionToken,
        });
      });
    };
  },

  injectionToken: extensionRegistratorInjectionToken,
});

export default extensionResourceMapRegistratorInjectable;
