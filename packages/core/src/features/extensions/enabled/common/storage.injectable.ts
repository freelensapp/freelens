/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isDefined } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { action, toJS } from "mobx";
import z from "zod";
import { createCorePersistentStorageInjectionToken } from "../../../persistent-storage/common/core-storage";
import persistentStorageMigrationsInjectable from "../../../persistent-storage/common/migrations.injectable";
import storageMigrationVersionInjectable from "../../../persistent-storage/common/storage-migration-version.injectable";
import { enabledExtensionsMigrationDeclarationInjectionToken } from "./migrations";
import enabledExtensionsStateInjectable from "./state.injectable";

import type { LensExtensionId } from "../../../../extensions/installed-extension";
import type { LensExtensionState } from "./state.injectable";

const stateModel = z.object({
  enabled: z.boolean(),
  name: z.string(),
});

interface EnabledExtensionsStorageModal {
  extensions: [LensExtensionId, LensExtensionState][];
}

const enabledExtensionsPersistentStorageInjectable = getInjectable({
  id: "enabled-extensions-persistent-storage",
  instantiate: (di) => {
    const createPersistentStorage = di.inject(createCorePersistentStorageInjectionToken);
    const state = di.inject(enabledExtensionsStateInjectable);

    return createPersistentStorage<EnabledExtensionsStorageModal>({
      configName: "lens-extensions",
      fromStore: action(({ extensions: rawExtensions = [] }) => {
        const extensions = rawExtensions
          .map(([key, value]) => {
            const verification = stateModel.safeParse(value);

            if (!verification.success) {
              return undefined;
            }

            return [key, verification.data] as const;
          })
          .filter(isDefined);

        state.replace(extensions);
      }),
      toJSON: () => ({
        extensions: [...toJS(state)],
      }),
      // The version and the migrations are conf's, so they apply in main only;
      // a frame gets the state of main's store.
      projectVersion: di.inject(storageMigrationVersionInjectable, enabledExtensionsMigrationDeclarationInjectionToken),
      migrations: di.inject(persistentStorageMigrationsInjectable, enabledExtensionsMigrationDeclarationInjectionToken),
    });
  },
});

export default enabledExtensionsPersistentStorageInjectable;
