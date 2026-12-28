/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { MouseEvent } from "react";

import type { ViewNode } from "./select-view";
import type { Gap } from "./types";

export interface MapNodeData extends Record<string, unknown> {
  readonly node: ViewNode;
  /** The letters of the bead, when the kind gives them. */
  readonly shortName?: string;
  /** It is what the map is about, and stands out. */
  readonly isCurrent: boolean;
  /** What a click does, for the tooltip. */
  readonly action?: string;
  /** Without it, a click on the node does nothing. */
  readonly onSelect?: (event: MouseEvent, node: ViewNode) => void;
}

/**
 * The hash of the content that the generators of Kustomize put after the name of a ConfigMap or a Secret. It tells one
 * generation from the next, so it stays visible when the name is too long.
 */
const generatorHash = /-[bcdfghkmt2456789]{10}$/;

export const NodeName = ({ node: { kind, label } }: { node: ViewNode }) => {
  const hash = kind === "ConfigMap" || kind === "Secret" ? generatorHash.exec(label)?.[0] : undefined;

  return (
    <span className="name">
      <span className="base">{hash ? label.slice(0, -hash.length) : label}</span>
      {hash && <span className="hash">{hash}</span>}
    </span>
  );
};

const placeholderTexts = { reference: undefined, missing: "Not found", unreadable: "Could not be read" };

export const statusOf = ({ placeholder, status }: Pick<ViewNode, "placeholder" | "status">) =>
  placeholder ? placeholderTexts[placeholder] : status;

export const gapsOf = ({ gaps }: ViewNode): Gap[] => [gaps?.before, gaps?.after].filter((gap) => gap !== undefined);

/** All that is known about a node, and what a click on it does. */
export const tooltipOf = (node: ViewNode, action?: string) =>
  [
    `${node.kind} ${node.label}`,
    node.namespace,
    node.detail,
    statusOf(node),
    ...gapsOf(node).map(({ detail }) => detail),
    action,
  ]
    .filter(Boolean)
    .join("\n");

export const accessibleNameOf = (node: ViewNode) =>
  [node.kind, node.label, statusOf(node), node.detail, ...gapsOf(node).map(({ text }) => text)]
    .filter(Boolean)
    .join(", ");
