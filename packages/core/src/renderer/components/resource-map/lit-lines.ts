/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames } from "@freelensapp/utilities";

import type { Edge } from "@xyflow/react";

/**
 * Makes the lines of a node stand out. They come last, as the lines share parts of their ways, and the last one is drawn
 * over the others. The other lines stay the same objects, so that React Flow does not render them again.
 */
export const withLitLines = (edges: Edge[], litId: string | undefined): Edge[] => {
  const { lit = [], others = [] } = Object.groupBy(edges, ({ source, target }) =>
    source === litId || target === litId ? "lit" : "others",
  );

  if (lit.length === 0) return edges;

  return [
    ...others,
    ...lit.map((edge) => ({
      ...edge,
      className: cssNames(edge.className, "lit"),
      ...(typeof edge.markerEnd === "object" && { markerEnd: { ...edge.markerEnd, color: "var(--primary)" } }),
    })),
  ];
};
