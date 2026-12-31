/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { cssNames } from "@freelensapp/utilities";
import { observer } from "mobx-react";
import { Badge } from "../badge";
import { DrawerItem } from "../drawer";
import { getClassName, getTooltip } from "./components";
import { sortConditions } from "./utils";

import type { KubeObjectMetadata, KubeObjectStatus } from "@freelensapp/kube-object";

export interface KubeObjectConditionsDrawerProps {
  object: KubeObject;
  conditionTypePriorities?: Record<string, number>;

  /**
   * Types of conditions whose `False` status is the normal state of the object, such as
   * `Unused` of a PersistentVolumeClaim or `MemoryPressure` of a Node. They keep a neutral
   * badge when `False` instead of the error color that every other `False` condition gets.
   */
  normalWhenFalse?: string[];
}

export const KubeObjectConditionsDrawer = observer((props: KubeObjectConditionsDrawerProps) => {
  const { object, conditionTypePriorities, normalWhenFalse } = props;

  if (!object) {
    return null;
  }

  if (!(object instanceof KubeObject)) {
    return null;
  }

  const conditions = (object as KubeObject<KubeObjectMetadata, KubeObjectStatus>).status?.conditions;

  if (!conditions?.length) return null;

  return (
    <DrawerItem name="Conditions" className="conditions" hidden={!conditions?.length} labelsOnly>
      {sortConditions(conditions, conditionTypePriorities)?.map((condition) => {
        return (
          <Badge
            key={condition.type}
            label={condition.type}
            disabled={condition.status === "False"}
            tooltip={getTooltip(condition, `drawer-${object.getId()}-condition-${condition.type}`)}
            tooltipFormatters={{ tableView: true }}
            className={
              condition.status === "False" && normalWhenFalse?.includes(condition.type)
                ? cssNames(condition.type, condition.reason)
                : getClassName(condition)
            }
          />
        );
      })}
    </DrawerItem>
  );
});
