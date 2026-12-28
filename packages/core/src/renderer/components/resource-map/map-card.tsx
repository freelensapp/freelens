/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames } from "@freelensapp/utilities";
import { Handle, Position } from "@xyflow/react";
import { memo } from "react";
import { cardSize } from "./layout";
import { accessibleNameOf, gapsOf, type MapNodeData, NodeName, statusOf, tooltipOf } from "./map-node";

import type { Node, NodeProps } from "@xyflow/react";

/**
 * An object of the map, or what stands for several of them, with its kind, its status, its name and what it is. What it
 * should be connected with and is not comes before that.
 */
export const MapCard = memo(({ data: { node, isCurrent, action, onSelect } }: NodeProps<Node<MapNodeData>>) => {
  const { id, kind, detail, health, placeholder, type, gaps } = node;

  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <button
        type="button"
        className={cssNames("ResourceMapCard nopan", type, health, placeholder, { current: isCurrent })}
        aria-current={isCurrent || undefined}
        style={cardSize}
        disabled={!onSelect}
        title={tooltipOf(node, action)}
        aria-label={accessibleNameOf(node)}
        data-testid={`resource-map-node-${id}`}
        onClick={(event) => onSelect?.(event, node)}
      >
        <span className="kind">{kind}</span>
        <span className="status">{statusOf(node)}</span>
        <span className={cssNames("line", { gaps })}>
          <NodeName node={node} />
          {!gaps && detail && <span className="detail">{detail}</span>}
          {gapsOf(node).map(({ text, isSuspicious }) => (
            <span key={text} className={cssNames("gap", { suspicious: isSuspicious })}>
              {text}
            </span>
          ))}
        </span>
        {(["before", "after"] as const).map(
          (side) =>
            gaps?.[side] && (
              <span key={side} className={cssNames("stub", side, { suspicious: gaps[side].isSuspicious })} />
            ),
        )}
      </button>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
});
