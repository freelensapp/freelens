/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./volume-claim-details.scss";

import { storageClassApiInjectable } from "@freelensapp/kube-api-specifics";
import { PersistentVolumeClaim } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { Link } from "@freelensapp/routing";
import { cssNames, stopPropagation } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React, { Fragment } from "react";
import { Badge } from "../badge";
import { DrawerItem, DrawerTitle } from "../drawer";
import getDetailsUrlInjectable from "../kube-detail-params/get-details-url.injectable";
import { KubeObjectConditionsDrawer } from "../kube-object-conditions";
import podStoreInjectable from "../workloads-pods/store.injectable";

import type { StorageClassApi } from "@freelensapp/kube-api";
import type { Logger } from "@freelensapp/logger";

import type { GetDetailsUrl } from "../kube-detail-params/get-details-url.injectable";
import type { KubeObjectDetailsProps } from "../kube-object-details";
import type { PodStore } from "../workloads-pods/store";

/**
 * A resize or a modification that cannot be done is the only failure among
 * the known values; an unknown value is shown as it is, without a color.
 */
function isInfeasible(status: string | undefined) {
  return status?.endsWith("Infeasible") ?? false;
}

export interface PersistentVolumeClaimDetailsProps extends KubeObjectDetailsProps<PersistentVolumeClaim> {}

interface Dependencies {
  getDetailsUrl: GetDetailsUrl;
  podStore: PodStore;
  storageClassApi: StorageClassApi;
  logger: Logger;
}

@observer
class NonInjectedPersistentVolumeClaimDetails extends React.Component<
  PersistentVolumeClaimDetailsProps & Dependencies
> {
  render() {
    const { object: volumeClaim, podStore, getDetailsUrl, storageClassApi, logger } = this.props;

    if (!volumeClaim) {
      return null;
    }

    if (!(volumeClaim instanceof PersistentVolumeClaim)) {
      logger.error(
        "[PersistentVolumeClaimDetails]: passed object that is not an instanceof PersistentVolumeClaim",
        volumeClaim,
      );

      return null;
    }

    const { storageClassName, accessModes, volumeAttributesClassName } = volumeClaim.spec;
    const {
      accessModes: volumeAccessModes,
      capacity,
      allocatedResources,
      allocatedResourceStatuses,
      currentVolumeAttributesClassName,
      modifyVolumeStatus,
    } = volumeClaim.status ?? {};
    const resizeStatus = allocatedResourceStatuses?.storage;
    const pods = podStore.getPodsByPersistentVolumeClaim(volumeClaim);

    const storageClassDetailsUrl = getDetailsUrl(
      storageClassApi.formatUrlForNotListing({
        name: storageClassName,
      }),
    );

    return (
      <div className="PersistentVolumeClaimDetails">
        <DrawerItem name="Requested Access Modes">{accessModes?.join(", ")}</DrawerItem>
        <DrawerItem name="Volume Access Modes" hidden={!volumeAccessModes?.length}>
          {volumeAccessModes?.join(", ")}
        </DrawerItem>
        <DrawerItem name="Storage Class Name">
          <Link key="link" to={storageClassDetailsUrl} onClick={stopPropagation}>
            {storageClassName}
          </Link>
        </DrawerItem>
        <DrawerItem name="Requested Storage">{volumeClaim.getStorage()}</DrawerItem>
        <DrawerItem name="Volume Capacity" hidden={!capacity?.storage}>
          {capacity?.storage}
        </DrawerItem>
        <DrawerItem name="Allocated Storage" hidden={!allocatedResources?.storage}>
          {allocatedResources?.storage}
        </DrawerItem>
        <DrawerItem name="Resize Status" hidden={!resizeStatus} labelsOnly>
          <Badge label={resizeStatus} className={cssNames("resize-status", { error: isInfeasible(resizeStatus) })} />
        </DrawerItem>
        <DrawerItem name="Requested Volume Attributes Class" hidden={!volumeAttributesClassName}>
          {volumeAttributesClassName}
        </DrawerItem>
        <DrawerItem name="Current Volume Attributes Class" hidden={!currentVolumeAttributesClassName}>
          {currentVolumeAttributesClassName}
        </DrawerItem>
        <DrawerItem name="Volume Modification" hidden={!modifyVolumeStatus?.status} labelsOnly>
          <Badge
            label={modifyVolumeStatus?.status}
            className={cssNames("modify-volume-status", { error: isInfeasible(modifyVolumeStatus?.status) })}
          />
        </DrawerItem>
        <DrawerItem name="Target Volume Attributes Class" hidden={!modifyVolumeStatus?.targetVolumeAttributesClassName}>
          {modifyVolumeStatus?.targetVolumeAttributesClassName}
        </DrawerItem>
        <DrawerItem name="Pods" className="pods">
          {pods.map((pod) => (
            <Link key={pod.getId()} to={getDetailsUrl(pod.selfLink)}>
              {pod.getName()}
            </Link>
          ))}
        </DrawerItem>
        <DrawerItem name="Status">{volumeClaim.getStatus()}</DrawerItem>
        <KubeObjectConditionsDrawer object={volumeClaim} normalWhenFalse={["Unused"]} />

        <DrawerTitle>Selector</DrawerTitle>

        <DrawerItem name="Match Labels" labelsOnly>
          {volumeClaim.getMatchLabels().map((label) => (
            <Badge key={label} label={label} />
          ))}
        </DrawerItem>

        <DrawerItem name="Match Expressions">
          {volumeClaim.getMatchExpressions().map(({ key, operator, values }, i) => (
            <Fragment key={i}>
              <DrawerItem name="Key">{key}</DrawerItem>
              <DrawerItem name="Operator">{operator}</DrawerItem>
              <DrawerItem name="Values">{values?.join(", ")}</DrawerItem>
            </Fragment>
          ))}
        </DrawerItem>
      </div>
    );
  }
}

export const PersistentVolumeClaimDetails = withInjectables<Dependencies, PersistentVolumeClaimDetailsProps>(
  NonInjectedPersistentVolumeClaimDetails,
  {
    getProps: (di, props) => ({
      ...props,
      getDetailsUrl: di.inject(getDetailsUrlInjectable),
      podStore: di.inject(podStoreInjectable),
      storageClassApi: di.inject(storageClassApiInjectable),
      logger: di.inject(loggerInjectionToken),
    }),
  },
);
