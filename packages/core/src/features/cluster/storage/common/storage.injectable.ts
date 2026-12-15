/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { iter } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { action, compareStructural } from "mobx";
import { Cluster } from "../../../../common/cluster/cluster";
import storeMigrationVersionInjectable from "../../../../common/vars/store-migration-version.injectable";
import { createCorePersistentStorageInjectionToken } from "../../../persistent-storage/common/core-storage";
import persistentStorageMigrationsInjectable from "../../../persistent-storage/common/migrations.injectable";
import { clusterStoreMigrationInjectionToken } from "./migration-token";
import clustersStateInjectable from "./state.injectable";

import type { ClusterId, ClusterModel } from "../../../../common/cluster-types";

export interface ClusterStoreModel {
  clusters?: ClusterModel[];
}

const clustersPersistentStorageInjectable = getInjectable({
  id: "clusters-persistent-storage",
  instantiate: (di) => {
    const createPersistentStorage = di.inject(createCorePersistentStorageInjectionToken);
    const clustersState = di.inject(clustersStateInjectable);
    const logger = di.inject(loggerInjectionToken);

    return createPersistentStorage<ClusterStoreModel>({
      configName: "lens-cluster-store",
      accessPropertiesByDotNotation: false, // To make dots safe in cluster context names
      syncOptions: {
        equals: compareStructural,
      },
      projectVersion: di.inject(storeMigrationVersionInjectable),
      migrations: di.inject(persistentStorageMigrationsInjectable, clusterStoreMigrationInjectionToken),
      fromStore: action(({ clusters = [] }) => {
        const currentClusters = new Map(clustersState);
        const newClusters = new Map<ClusterId, Cluster>();

        for (const clusterModel of clusters) {
          try {
            let cluster = currentClusters.get(clusterModel.id);

            if (cluster) {
              cluster.updateModel(clusterModel);
            } else {
              cluster = new Cluster(clusterModel);
            }

            newClusters.set(clusterModel.id, cluster);
          } catch (error) {
            logger.warn(`[CLUSTER-STORE]: Failed to update/create a cluster: ${error}`);
          }
        }

        clustersState.replace(newClusters);
      }),
      toJSON: () => ({
        clusters: iter
          .chain(clustersState.values())
          .map((cluster) => cluster.toJSON())
          .toArray(),
      }),
    });
  },
});

export default clustersPersistentStorageInjectable;
