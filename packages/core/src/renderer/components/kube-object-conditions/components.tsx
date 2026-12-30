/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames, isIso8601DateString } from "@freelensapp/utilities";
import { upperFirst } from "es-toolkit";
import * as yaml from "js-yaml";
import { defaultYamlDumpOptions } from "../../../common/yaml-dump-options";
import { DurationAbsoluteTimestamp } from "../events";

import type { Condition } from "@freelensapp/kube-object";

export function getTooltip(condition: Condition, id: string) {
  return (
    <>
      {Object.entries(condition)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([key, value]) => {
          if (value === undefined) return null;
          if (value === null) return null;
          if (typeof value === "string") {
            if (isIso8601DateString(value)) {
              value = <DurationAbsoluteTimestamp timestamp={value} />;
            }
          } else {
            value = yaml.dump(value, defaultYamlDumpOptions);
          }
          return (
            <div key={key} className="flex gap-2 items-center">
              <div className="name">{upperFirst(key)}</div>
              <div className="value">{value}</div>
            </div>
          );
        })}
    </>
  );
}

export function getClassName(condition: Condition, ...additionalClasses: string[]) {
  if (condition.status === "False" || condition.status === "Unknown") {
    return cssNames("error", ...additionalClasses);
  }
  return cssNames(condition.type, condition.reason, ...additionalClasses);
}
