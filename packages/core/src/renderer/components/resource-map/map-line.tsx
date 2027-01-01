/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { BaseEdge } from "@xyflow/react";
import { memo } from "react";

import type { Edge, EdgeProps } from "@xyflow/react";

export interface MapLineData extends Record<string, unknown> {
  /** The way that the map has found around the cards or the beads, which React Flow does not know. */
  readonly path: string;
}

export const MapLine = memo(({ id, data, markerEnd }: EdgeProps<Edge<MapLineData>>) => (
  <BaseEdge id={id} path={data?.path ?? ""} markerEnd={markerEnd} />
));
