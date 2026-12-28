/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames } from "@freelensapp/utilities";
import { Handle, Position } from "@xyflow/react";
import { memo } from "react";
import { cardSize } from "./layout";

import type { Node, NodeProps } from "@xyflow/react";
import type { MouseEvent } from "react";

import type { ViewNode } from "./select-view";

export interface MapCardData extends Record<string, unknown> {
  readonly node: ViewNode;
  /** It is what the map is about, and stands out. */
  readonly isCurrent: boolean;
  /** What a click does, for the tooltip. */
  readonly action?: string;
  /** Without it, a click on the card does nothing. */
  readonly onSelect?: (event: MouseEvent, node: ViewNode) => void;
}

/**
 * The hash of the content that the generators of Kustomize put after the name of a ConfigMap or a Secret. It tells one
 * generation from the next, so it stays visible when the name is too long.
 */
const generatorHash = /-[bcdfghkmt2456789]{10}$/;

const CardName = ({ node: { kind, label } }: { node: ViewNode }) => {
  const hash = kind === "ConfigMap" || kind === "Secret" ? generatorHash.exec(label)?.[0] : undefined;

  return (
    <span className="name">
      <span className="base">{hash ? label.slice(0, -hash.length) : label}</span>
      {hash && <span className="hash">{hash}</span>}
    </span>
  );
};

/** An object of the map, or what stands for several of them, with its kind, its status, its name and what it is. */
export const MapCard = memo(({ data: { node, isCurrent, action, onSelect } }: NodeProps<Node<MapCardData>>) => {
  const { id, kind, label, namespace, detail, health, placeholder, type } = node;
  const status = placeholder === "missing" ? "Not found" : node.status;

  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <button
        type="button"
        className={cssNames("ResourceMapCard nopan", type, health, placeholder, { current: isCurrent })}
        aria-current={isCurrent || undefined}
        style={cardSize}
        disabled={!onSelect}
        title={[`${kind} ${label}`, namespace, detail, status, action].filter(Boolean).join("\n")}
        aria-label={[kind, label, status, detail].filter(Boolean).join(", ")}
        data-testid={`resource-map-node-${id}`}
        onClick={(event) => onSelect?.(event, node)}
      >
        <span className="kind">{kind}</span>
        <span className="status">{status}</span>
        <span className="line">
          <CardName node={node} />
          {detail && <span className="detail">{detail}</span>}
        </span>
      </button>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
});
