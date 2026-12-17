/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Badge } from "../badge";
import { DrawerItem } from "../drawer";
import { sameResourceLists } from "./resource-lists";

import type { ResourceRequirements } from "@freelensapp/kube-object";

import type { ResourceList } from "./resource-lists";

export interface PodDetailsResourcesProps {
  /**
   * The requests and limits of the spec: what was asked for.
   */
  spec: ResourceRequirements | undefined;

  /**
   * The `resources` of the status: the requests and limits the node applied.
   */
  applied?: ResourceRequirements;

  /**
   * The `allocatedResources` of the status: the requests the node allocated.
   */
  allocated?: ResourceList;

  /**
   * The `overhead` of a Pod, which the node allocates on top of its requests.
   */
  overhead?: ResourceList;
}

function ResourceListItem({ name, list }: { name: string; list: ResourceList | undefined }) {
  const entries = Object.entries(list ?? {});

  if (entries.length === 0) {
    return null;
  }

  return (
    <DrawerItem name={name} labelsOnly>
      {entries.map(([key, value]) => (
        <Badge key={key} label={`${key}=${value}`} />
      ))}
    </DrawerItem>
  );
}

/**
 * The requests and limits of a container or of a Pod, followed by the ones the node allocated and
 * applied wherever these differ from the spec: while a resize in place is pending or in progress,
 * and after one the node could not apply. A status without them, as older clusters report it,
 * shows the spec alone.
 */
export function PodDetailsResources({ spec, applied, allocated, overhead }: PodDetailsResourcesProps) {
  // Until the node admits a resize, what it allocated is what it applied, so one row says both.
  const showAllocated =
    allocated !== undefined &&
    !sameResourceLists([spec?.requests, overhead], allocated) &&
    !(applied?.requests && sameResourceLists(applied.requests, allocated));
  const showAppliedRequests = applied !== undefined && !sameResourceLists(spec?.requests, applied.requests);
  const showAppliedLimits = applied !== undefined && !sameResourceLists(spec?.limits, applied.limits);

  return (
    <>
      <ResourceListItem name="Requests" list={spec?.requests} />
      {showAllocated && <ResourceListItem name="Allocated Requests" list={allocated} />}
      {showAppliedRequests && <ResourceListItem name="Applied Requests" list={applied?.requests} />}
      <ResourceListItem name="Limits" list={spec?.limits} />
      {showAppliedLimits && <ResourceListItem name="Applied Limits" list={applied?.limits} />}
    </>
  );
}
