/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Spinner } from "@freelensapp/spinner";
import { cssNames, interval } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useEffect, useState } from "react";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { ClusterNoMetrics } from "./cluster-no-metrics";
import styles from "./cluster-pie-charts.module.scss";
import { getMetricsServerLastPoints } from "./metrics-server-last-points";

import type { Node } from "@freelensapp/kube-object";

import type { ReactNode } from "react";

import type { ClusterContext } from "../../cluster-frame-context/cluster-frame-context";
import type { NodeStore } from "../nodes/store";
import type { PodStore } from "../workloads-pods/store";
import type { ClusterLastPoints } from "./cluster-capacity-cards";
import type { ClusterOverviewResource } from "./cluster-metrics.injectable";

const refreshSeconds = 30;

export interface ClusterMetricsServerCapacityProps {
  nodes: Node[];
  children: (lastPoints: ClusterLastPoints, isWaiting: (resource: ClusterOverviewResource) => boolean) => ReactNode;
}

interface Dependencies {
  nodeStore: NodeStore;
  podStore: PodStore;
  context: ClusterContext;
}

const NonInjectedClusterMetricsServerCapacity = observer(
  ({ nodes, children, nodeStore, podStore, context }: ClusterMetricsServerCapacityProps & Dependencies) => {
    // Undefined until the first answer. A failed refresh hides the usage of the previous one, which is not current.
    const [hasAnswered, setHasAnswered] = useState<boolean>();

    useEffect(() => {
      let isLoading = false;
      const refresh = interval(refreshSeconds, () => {
        // An answer slower than the interval would otherwise replace the one of a later request.
        if (isLoading) {
          return;
        }

        isLoading = true;
        void nodeStore.loadKubeMetrics().then((isLoaded) => {
          isLoading = false;
          setHasAnswered(isLoaded);
        });
      });

      refresh.start(true);

      return () => refresh.stop();
    }, [nodeStore]);

    if (hasAnswered === undefined) {
      return (
        <div className={cssNames(styles.empty, "flex justify-center items-center grow shrink-0 basis-0")}>
          <Spinner />
        </div>
      );
    }

    const reportedNodes = nodes.filter((node) => Number.isFinite(nodeStore.getNodeKubeMetrics(node).cpu));

    if (!hasAnswered || !reportedNodes.length) {
      return (
        <div className={styles.noMetrics}>
          <ClusterNoMetrics className={styles.empty} />
        </div>
      );
    }

    // The overview watches the pods of the selected namespaces: those of a part of them say nothing of the nodes.
    const arePodsWanted = context.hasSelectedAll && podStore.loadErrors.length === 0;
    const arePodsLoaded = podStore.isLoaded && !podStore.isLoading;
    const lastPoints = getMetricsServerLastPoints(
      reportedNodes,
      nodeStore,
      arePodsWanted && arePodsLoaded ? podStore : undefined,
    );

    return (
      <div className="flex flex-col grow">
        {children(lastPoints, (resource) => resource === "pods" && arePodsWanted && !arePodsLoaded)}
        <p className={styles.source}>
          Current usage reported by Metrics Server
          {reportedNodes.length < nodes.length && ` for ${reportedNodes.length} of ${nodes.length} nodes`}.
        </p>
      </div>
    );
  },
);

/**
 * The usage of the cluster from Metrics Server, for a cluster whose Prometheus gives none. Metrics Server knows only
 * the current usage, so it has nothing for the charts over time. Without it either, says that there are no metrics.
 */
export const ClusterMetricsServerCapacity = withInjectables<Dependencies, ClusterMetricsServerCapacityProps>(
  NonInjectedClusterMetricsServerCapacity,
  {
    getProps: (di, props) => ({
      ...props,
      nodeStore: di.inject(nodeStoreInjectable),
      podStore: di.inject(podStoreInjectable),
      context: di.inject(clusterFrameContextForNamespacedResourcesInjectable),
    }),
  },
);
