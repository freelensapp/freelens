/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import catalogCategoryRegistryInjectable from "../../../common/catalog/category-registry.injectable";
import requestClusterKubeconfigContextsInjectable from "../../../features/cluster/kubeconfig-contexts/renderer/request-cluster-kubeconfig-contexts.injectable";
import getClusterByIdInjectable from "../../../features/cluster/storage/common/get-by-id.injectable";
import openDeleteClusterDialogInjectable from "../../components/delete-cluster-dialog/open.injectable";
import { beforeFrameStartsSecondInjectionToken } from "../tokens";

const setupKubernetesClusterContextMenuOpenInjectable = getInjectable({
  id: "setup-kubernetes-cluster-context-menu-open",
  instantiate: (di) => ({
    run: () => {
      const catalogCategoryRegistry = di.inject(catalogCategoryRegistryInjectable);
      const openDeleteClusterDialog = di.inject(openDeleteClusterDialogInjectable);
      const getClusterById = di.inject(getClusterByIdInjectable);
      const logger = di.inject(loggerInjectionToken);
      const requestClusterKubeconfigContexts = di.inject(requestClusterKubeconfigContextsInjectable);

      catalogCategoryRegistry
        .getForGroupKind("entity.k8slens.dev", "KubernetesCluster")
        ?.on("contextMenuOpen", (entity, context) => {
          if (entity.metadata?.source == "local") {
            context.menuItems.push({
              title: "Remove",
              icon: "delete",
              onClick: async () => {
                const clusterId = entity.getId();
                const cluster = getClusterById(entity.getId());

                if (!cluster) {
                  return logger.warn("[KUBERNETES-CLUSTER]: cannot delete cluster, does not exist in store", {
                    clusterId,
                  });
                }

                const { error, ...config } = await requestClusterKubeconfigContexts(clusterId);

                if (error) {
                  logger.error("[KUBERNETES-CLUSTER]: failed to parse kubeconfig file", { clusterId, error });
                } else {
                  openDeleteClusterDialog(config, cluster);
                }
              },
            });
          }
        });
    },
  }),
  injectionToken: beforeFrameStartsSecondInjectionToken,
});

export default setupKubernetesClusterContextMenuOpenInjectable;
