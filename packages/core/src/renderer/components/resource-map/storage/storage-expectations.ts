/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapExpectations } from "../types";

/**
 * A claim that something owns is kept by it, such as by a database that is stopped for now. That a claim has no volume
 * is in its status, and is normal while its class waits for the first pod.
 */
export const expectsOfClaim = ({ metadata }: KubeObject): ResourceMapExpectations =>
  metadata.ownerReferences?.length
    ? {}
    : {
        before: {
          what: "pod",
          kinds: [
            { kind: "Pod", apiVersion: "v1" },
            { kind: "Deployment", apiVersion: "apps/v1" },
            { kind: "StatefulSet", apiVersion: "apps/v1" },
            { kind: "DaemonSet", apiVersion: "apps/v1" },
            { kind: "CronJob", apiVersion: "batch/v1" },
          ],
        },
      };
