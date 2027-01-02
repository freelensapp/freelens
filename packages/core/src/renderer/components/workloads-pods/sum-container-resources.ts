/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cpuUnitsToNumber, unitsToBytes } from "@freelensapp/utilities";

import type { Pod } from "@freelensapp/kube-object";

/**
 * The CPU, in cores, and the memory, in bytes, that the containers of the pods request or are limited to.
 */
export function sumContainerResources(pods: Pod[], kind: "requests" | "limits"): { cpu: number; memory: number } {
  let cpu = 0;
  let memory = 0;

  for (const pod of pods) {
    for (const container of pod.getContainers()) {
      const resources = container.resources?.[kind];

      cpu += cpuUnitsToNumber(resources?.cpu ?? "") ?? 0;
      memory += unitsToBytes(resources?.memory ?? "") || 0;
    }
  }

  return { cpu, memory };
}
