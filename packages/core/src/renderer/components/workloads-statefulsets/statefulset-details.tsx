/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./statefulset-details.scss";

import { StatefulSet } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import { Badge } from "../badge";
import { DrawerItem } from "../drawer";
import { PodDetailsAffinities } from "../workloads-pods/pod-details-affinities";
import { PodDetailsList } from "../workloads-pods/pod-details-list";
import { PodDetailsStatuses } from "../workloads-pods/pod-details-statuses";
import { PodDetailsTolerations } from "../workloads-pods/pod-details-tolerations";
import { PodDetailsTopologySpreadConstraints } from "../workloads-pods/pod-details-topology-spread-constraints";
import podStoreInjectable from "../workloads-pods/store.injectable";
import statefulSetStoreInjectable from "./store.injectable";

import type { Logger } from "@freelensapp/logger";

import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { KubeObjectDetailsProps } from "../kube-object-details";
import type { PodStore } from "../workloads-pods/store";
import type { StatefulSetStore } from "./store";

export interface StatefulSetDetailsProps extends KubeObjectDetailsProps<StatefulSet> {}

interface Dependencies {
  subscribeStores: SubscribeStores;
  podStore: PodStore;
  statefulSetStore: StatefulSetStore;
  logger: Logger;
}

@observer
class NonInjectedStatefulSetDetails extends React.Component<StatefulSetDetailsProps & Dependencies> {
  private readonly disposers: (() => void)[] = [];

  componentDidMount() {
    this.disposers.push(this.props.subscribeStores([this.props.podStore]));
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  render() {
    const { object: statefulSet, statefulSetStore, logger } = this.props;

    if (!statefulSet) {
      return null;
    }

    if (!(statefulSet instanceof StatefulSet)) {
      logger.error("[StatefulSetDetails]: passed object that is not an instanceof StatefulSet", statefulSet);

      return null;
    }

    const images = statefulSet.getImages();
    const selectors = statefulSet.getSelectors();
    const nodeSelector = statefulSet.getNodeSelectors();
    const childPods = statefulSetStore.getChildPods(statefulSet);
    const hasVolumeClaimTemplates = (statefulSet.spec.volumeClaimTemplates ?? []).length > 0;
    const { whenDeleted, whenScaled } = statefulSet.getPersistentVolumeClaimRetentionPolicy();

    return (
      <div className="StatefulSetDetails">
        {selectors.length && (
          <DrawerItem name="Selector" labelsOnly>
            {selectors.map((label) => (
              <Badge key={label} label={label} />
            ))}
          </DrawerItem>
        )}
        {nodeSelector.length > 0 && (
          <DrawerItem name="Node Selector" labelsOnly>
            {nodeSelector.map((label) => (
              <Badge key={label} label={label} />
            ))}
          </DrawerItem>
        )}
        {images.length > 0 && (
          <DrawerItem name="Images">
            {images.map((image) => (
              <p key={image}>{image}</p>
            ))}
          </DrawerItem>
        )}
        {statefulSet.spec.ordinals && <DrawerItem name="Start Ordinal">{statefulSet.getStartOrdinal()}</DrawerItem>}
        {hasVolumeClaimTemplates && (
          <DrawerItem name="PVC Retention Policy">
            {`${whenDeleted} when deleted, ${whenScaled} when scaled`}
          </DrawerItem>
        )}
        <PodDetailsTolerations workload={statefulSet} />
        <PodDetailsAffinities workload={statefulSet} />
        <PodDetailsTopologySpreadConstraints workload={statefulSet} />
        <DrawerItem name="Pod Status" className="pod-status">
          <PodDetailsStatuses pods={childPods} />
        </DrawerItem>
        <PodDetailsList pods={childPods} owner={statefulSet} />
      </div>
    );
  }
}

export const StatefulSetDetails = withInjectables<Dependencies, StatefulSetDetailsProps>(
  NonInjectedStatefulSetDetails,
  {
    getProps: (di, props) => ({
      ...props,
      subscribeStores: di.inject(subscribeStoresInjectable),
      podStore: di.inject(podStoreInjectable),
      statefulSetStore: di.inject(statefulSetStoreInjectable),
      logger: di.inject(loggerInjectionToken),
    }),
  },
);
