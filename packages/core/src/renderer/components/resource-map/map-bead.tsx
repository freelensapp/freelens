/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames } from "@freelensapp/utilities";
import { Handle, Position } from "@xyflow/react";
import { memo } from "react";
import { beadSize } from "./bead-layout";
import { accessibleNameOf, gapsOf, type MapNodeData, NodeName, tooltipOf } from "./map-node";
import { shortKindOf } from "./short-kind";

import type { Node, NodeProps } from "@xyflow/react";
import type { MouseEvent } from "react";

/** The most characters of a status that fit next to a bead. */
const maxStatusLength = 5;

/** An object of the map, or what stands for several of them, as a circle with the letters of its kind and its name. */
export const MapBead = memo(
  ({ data: { node, shortName, isCurrent, action, onSelect } }: NodeProps<Node<MapNodeData>>) => {
    const { id, kind, health, placeholder, shortStatus, type } = node;
    // A disabled button would keep the pointer from the node around it, which could not be dragged then.
    const [Bead, props] = onSelect
      ? (["button", { type: "button", onClick: (event: MouseEvent) => onSelect(event, node) }] as const)
      : (["div", { role: "img" }] as const);

    return (
      <Bead
        {...props}
        className={cssNames("ResourceMapBead nopan", type, health, placeholder, { current: isCurrent })}
        aria-current={isCurrent || undefined}
        style={beadSize}
        title={tooltipOf(node, action)}
        aria-label={accessibleNameOf(node)}
        data-testid={`resource-map-node-${id}`}
      >
        <span className="bead">
          {shortKindOf(kind, shortName)}
          {gapsOf(node).some(({ isSuspicious }) => isSuspicious) ? (
            <span className="mark">!</span>
          ) : (
            shortStatus && <span className="short-status">{shortStatus.slice(0, maxStatusLength)}</span>
          )}
          <Handle type="target" position={Position.Top} isConnectable={false} />
          <Handle type="source" position={Position.Top} isConnectable={false} />
        </span>
        <NodeName node={node} />
      </Bead>
    );
  },
);
