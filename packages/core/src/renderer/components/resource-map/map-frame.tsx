/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { memo } from "react";
import { cardSize } from "./layout";

import type { Node, NodeProps } from "@xyflow/react";

import type { LaneHeading } from "./layout";

export interface MapFrameData extends Record<string, unknown> {
  readonly title: string;
  readonly lanes: readonly LaneHeading[];
  /** Set for a namespace that the user opened. */
  readonly onCollapse?: (namespace: string) => void;
}

/** What holds the cards of a group together, with the headings of their lanes. */
export const MapFrame = memo(({ data: { title: group, lanes, onCollapse } }: NodeProps<Node<MapFrameData>>) => (
  <div className="ResourceMapFrame" data-testid={`resource-map-frame-${group}`}>
    <div className="title">
      <span className="text" title={group}>
        {group}
      </span>
      {onCollapse && <Icon material="unfold_less" small tooltip="Collapse" onClick={() => onCollapse(group)} />}
    </div>
    {lanes.map(({ title, x }) => (
      <div key={x} className="lane" style={{ left: x, width: cardSize.width }} title={title}>
        {title}
      </div>
    ))}
  </div>
));
