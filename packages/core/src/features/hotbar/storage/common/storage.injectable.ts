/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { iter } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { action, compareStructural } from "mobx";
import catalogCatalogEntityInjectable from "../../../../common/catalog-entities/general-catalog-entities/implementations/catalog-catalog-entity.injectable";
import welcomeCatalogEntityInjectable from "../../../../common/catalog-entities/general-catalog-entities/implementations/welcome-catalog-entity.injectable";
import storeMigrationVersionInjectable from "../../../../common/vars/store-migration-version.injectable";
import { createCorePersistentStorageInjectionToken } from "../../../persistent-storage/common/core-storage";
import persistentStorageMigrationsInjectable from "../../../persistent-storage/common/migrations.injectable";
import activeHotbarIdInjectable from "./active-id.injectable";
import createHotbarInjectable from "./create-hotbar.injectable";
import { hotbarStoreMigrationInjectionToken } from "./migrations-token";
import hotbarsStateInjectable from "./state.injectable";
import { defaultHotbarCells } from "./types";

import type { Hotbar, HotbarData } from "./hotbar";

export interface HotbarStoreModel {
  hotbars: HotbarData[];
  activeHotbarId: string | undefined;
}

const hotbarsPersistentStorageInjectable = getInjectable({
  id: "hotbars-persistent-storage",
  instantiate: (di) => {
    const state = di.inject(hotbarsStateInjectable);
    const createPersistentStorage = di.inject(createCorePersistentStorageInjectionToken);
    const catalogCatalogEntity = di.inject(catalogCatalogEntityInjectable);
    const welcomeCatalogEntity = di.inject(welcomeCatalogEntityInjectable);
    const activeHotbarId = di.inject(activeHotbarIdInjectable);
    const createHotbar = di.inject(createHotbarInjectable);

    return createPersistentStorage<HotbarStoreModel>({
      configName: "lens-hotbar-store",
      accessPropertiesByDotNotation: false, // To make dots safe in cluster context names
      syncOptions: {
        equals: compareStructural,
      },
      projectVersion: di.inject(storeMigrationVersionInjectable),
      migrations: di.inject(persistentStorageMigrationsInjectable, hotbarStoreMigrationInjectionToken),
      fromStore: action((data) => {
        if (!data.hotbars || !data.hotbars.length) {
          const hotbar = createHotbar({
            name: "Default",
          });
          hotbar.items[0] = {
            entity: {
              uid: welcomeCatalogEntity.metadata.uid,
              name: welcomeCatalogEntity.metadata.name,
              source: welcomeCatalogEntity.metadata.source,
            },
          };
          hotbar.items[1] = {
            entity: {
              uid: catalogCatalogEntity.metadata.uid,
              name: catalogCatalogEntity.metadata.name,
              source: catalogCatalogEntity.metadata.source,
            },
          };
          state.replace([[hotbar.id, hotbar]]);
        } else {
          state.replace(data.hotbars.map((hotbar) => [hotbar.id, createHotbar(hotbar)]));
        }

        for (const hotbar of state.values()) {
          ensureExactHotbarItemLength(hotbar);
        }

        if (data.activeHotbarId) {
          activeHotbarId.set(data.activeHotbarId);
        }

        const firstHotbarId = iter.first(state.values())?.id;

        if (!activeHotbarId.get()) {
          activeHotbarId.set(firstHotbarId);
        } else if (!iter.find(state.values(), (hotbar) => hotbar.id === activeHotbarId.get())) {
          activeHotbarId.set(firstHotbarId);
        }
      }),
      toJSON: () => ({
        hotbars: iter
          .chain(state.values())
          .map((hotbar) => hotbar.toJSON())
          .toArray(),
        activeHotbarId: activeHotbarId.get(),
      }),
    });
  },
});

export default hotbarsPersistentStorageInjectable;

/**
 * This function ensures that there are always exactly `defaultHotbarCells`
 * worth of items in the hotbar.
 * @param hotbar The hotbar to modify
 */
function ensureExactHotbarItemLength(hotbar: Hotbar) {
  // if there are not enough items
  while (hotbar.items.length < defaultHotbarCells) {
    hotbar.items.push(null);
  }

  // if for some reason the hotbar was overfilled before, remove as many entries
  // as needed, but prefer empty slots and items at the end first.
  while (hotbar.items.length > defaultHotbarCells) {
    const lastNull = hotbar.items.lastIndexOf(null);

    if (lastNull >= 0) {
      hotbar.items.splice(lastNull, 1);
    } else {
      hotbar.items.length = defaultHotbarCells;
    }
  }
}
