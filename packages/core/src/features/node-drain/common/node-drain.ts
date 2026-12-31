/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { Node } from "@freelensapp/kube-object";

/**
 * The annotation a node carries while Freelens drains it. Its value is the installation id of the
 * Freelens that runs the drain, see `installationIdInitializable`.
 */
export const nodeDrainAnnotation = "freelens.app/drain";

/**
 * What a drain terminal tab keeps. `requestedAt` tells a drain asked for in this run of Freelens
 * from a tab restored after a restart, which must not start the drain again.
 */
export interface NodeDrainTarget {
  node: string;
  requestedAt: number;
}

const nodeNamePattern = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;

export const nodeDrainTargetError = (target: Partial<NodeDrainTarget>): string | undefined => {
  if (!target.node || target.node.length > 253 || !nodeNamePattern.test(target.node)) return "Invalid node name.";
  if (!Number.isSafeInteger(target.requestedAt)) return "Invalid time of the request.";

  return undefined;
};

export const nodeDrainQuery = (target: NodeDrainTarget): Record<string, string> => ({
  type: "node-drain",
  drainNode: target.node,
  requestedAt: String(target.requestedAt),
});

export const parseNodeDrainQuery = (params: URLSearchParams): NodeDrainTarget | undefined => {
  if (params.get("type") !== "node-drain") return undefined;

  return {
    node: params.get("drainNode") ?? "",
    requestedAt: Number(params.get("requestedAt")),
  };
};

/**
 * The arguments of kubectl, after `--kubeconfig`, with the flags the node menu has always drained
 * with.
 */
export const nodeDrainArgs = (node: string): string[] => [
  "drain",
  node,
  "--delete-emptydir-data",
  "--ignore-daemonsets",
  "--force",
];

export const drainingInstallation = (node: Node): string | undefined =>
  node.metadata.annotations?.[nodeDrainAnnotation] || undefined;
