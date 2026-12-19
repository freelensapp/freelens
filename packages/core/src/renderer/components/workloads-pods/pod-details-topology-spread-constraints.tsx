/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Badge } from "../badge";
import { DrawerItem, DrawerParamToggler } from "../drawer";
import { formatLabelSelector } from "../label-selector/format-label-selector";
import styles from "./pod-details-topology-spread-constraints.module.scss";

import type { KubeObject, LabelSelector, TopologySpreadConstraint } from "@freelensapp/kube-object";

export interface KubeObjectWithTopologySpreadConstraints extends KubeObject {
  getTopologySpreadConstraints(): TopologySpreadConstraint[];
}

export interface PodDetailsTopologySpreadConstraintsProps {
  workload: KubeObjectWithTopologySpreadConstraints;
}

function LabelSelectorBadges({ selector }: { selector: LabelSelector }) {
  const requirements = formatLabelSelector(selector);

  if (requirements.length === 0) {
    return <>All</>;
  }

  return (
    <>
      {requirements.map((requirement, index) => (
        <Badge key={index} label={requirement} />
      ))}
    </>
  );
}

function TopologySpreadConstraintItems({ constraint }: { constraint: TopologySpreadConstraint }) {
  const {
    topologyKey,
    maxSkew,
    whenUnsatisfiable,
    labelSelector,
    minDomains,
    nodeAffinityPolicy,
    nodeTaintsPolicy,
    matchLabelKeys = [],
  } = constraint;

  return (
    <div className={styles.constraint} data-testid="topology-spread-constraint">
      <DrawerItem name="Topology Key">{topologyKey}</DrawerItem>
      <DrawerItem name="Max Skew">{maxSkew}</DrawerItem>
      <DrawerItem name="When Unsatisfiable">{whenUnsatisfiable}</DrawerItem>
      <DrawerItem name="Label Selector" labelsOnly={!!labelSelector}>
        {labelSelector && <LabelSelectorBadges selector={labelSelector} />}
      </DrawerItem>
      <DrawerItem name="Min Domains" hidden={minDomains === undefined}>
        {minDomains}
      </DrawerItem>
      <DrawerItem name="Node Affinity Policy" hidden={nodeAffinityPolicy === undefined}>
        {nodeAffinityPolicy}
      </DrawerItem>
      <DrawerItem name="Node Taints Policy" hidden={nodeTaintsPolicy === undefined}>
        {nodeTaintsPolicy}
      </DrawerItem>
      <DrawerItem name="Match Label Keys" hidden={matchLabelKeys.length === 0} labelsOnly>
        {matchLabelKeys.map((key) => (
          <Badge key={key} label={key} />
        ))}
      </DrawerItem>
    </div>
  );
}

export function PodDetailsTopologySpreadConstraints({ workload }: PodDetailsTopologySpreadConstraintsProps) {
  const constraints = workload.getTopologySpreadConstraints();

  if (!constraints.length) return null;

  return (
    <DrawerItem name="Topology Spread Constraints">
      <DrawerParamToggler label={constraints.length}>
        {constraints.map((constraint, index) => (
          // Constraints have no unique identifier, and two may share a topology key.
          <TopologySpreadConstraintItems key={index} constraint={constraint} />
        ))}
      </DrawerParamToggler>
    </DrawerItem>
  );
}
