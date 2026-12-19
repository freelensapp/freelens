/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import getClusterByIdInjectable from "../../features/cluster/storage/common/get-by-id.injectable";
import hostedClusterIdInjectable from "../cluster-frame-context/hosted-cluster-id.injectable";
import clusterViewRouteParametersInjectable from "../components/cluster-manager/cluster-view-route-parameters.injectable";

import type { IComputedValue } from "mobx";

/**
 * The accent color of the cluster the frame shows, or `undefined` when the frame shows no cluster
 * or the cluster has no accent of its own. A cluster frame shows its hosted cluster. The root frame
 * shows a cluster while the route is that cluster's view, and none on any other page, such as the
 * catalog, the welcome page or the preferences.
 *
 * The cluster is looked up on every read rather than once, as the clusters may not be loaded yet
 * when the theme is first applied.
 */
const clusterAccentColorInjectable = getInjectable({
  id: "cluster-accent-color",
  instantiate: (di): IComputedValue<string | undefined> => {
    const hostedClusterId = di.inject(hostedClusterIdInjectable);
    const getClusterById = di.inject(getClusterByIdInjectable);
    const clusterViewRouteParameters = di.inject(clusterViewRouteParametersInjectable);

    return computed(() => {
      const clusterId = hostedClusterId ?? clusterViewRouteParameters.clusterId.get();
      const cluster = clusterId ? getClusterById(clusterId) : undefined;

      return cluster?.preferences.accentColor || undefined;
    });
  },
});

export default clusterAccentColorInjectable;
