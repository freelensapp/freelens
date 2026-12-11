/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { summarizeNetworkGraph } from "@freelensapp/kube-object";
import { observer } from "mobx-react";
import styles from "./network-topology-map.module.scss";

import type { NetworkGraph, NetworkGraphNode, NetworkGraphNodeKind } from "@freelensapp/kube-object";

export interface NetworkTopologyMapProps {
  graph: NetworkGraph;
  onSelectNode?: (node: NetworkGraphNode) => void;
}

const columnX: Record<NetworkGraphNodeKind, number> = {
  Service: 10,
  EndpointSlice: 300,
  Pod: 590,
};

const NODE_WIDTH = 250;
const NODE_HEIGHT = 56;
const ROW_GAP = 16;

interface PositionedNode {
  node: NetworkGraphNode;
  x: number;
  y: number;
}

export function layoutNetworkGraph(graph: NetworkGraph): {
  positioned: PositionedNode[];
  width: number;
  height: number;
} {
  const nextRow: Record<NetworkGraphNodeKind, number> = { Service: 0, EndpointSlice: 0, Pod: 0 };
  const positioned = graph.nodes.map((node) => {
    const row = nextRow[node.kind];

    nextRow[node.kind] += 1;

    return { node, x: columnX[node.kind], y: 10 + row * (NODE_HEIGHT + ROW_GAP) };
  });
  const rows = Math.max(1, ...Object.values(nextRow));

  return {
    positioned,
    width: columnX.Pod + NODE_WIDTH + 10,
    height: 10 + rows * (NODE_HEIGHT + ROW_GAP),
  };
}

/**
 * The declared path Service -> EndpointSlice -> Pod as SVG in the DOM.
 * Each node is a real focusable element with the verdict in text, and the
 * identical facts are repeated as a plain summary list, so no reader —
 * human, screen reader or agent — depends on the drawing alone.
 */
export const NetworkTopologyMap = observer(({ graph, onSelectNode }: NetworkTopologyMapProps) => {
  const { positioned, width, height } = layoutNetworkGraph(graph);
  const byId = new Map(positioned.map((entry) => [entry.node.id, entry]));
  const summary = summarizeNetworkGraph(graph);

  if (graph.nodes.length === 0) {
    return (
      <div data-testid="network-topology-map">
        <p>No services to draw.</p>
      </div>
    );
  }

  return (
    <div className={styles.map} data-testid="network-topology-map">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label="Declared traffic path from Services through EndpointSlices to Pods"
      >
        <title>Network topology (declared state)</title>
        {graph.edges.map((edge) => {
          const from = byId.get(edge.from);
          const to = byId.get(edge.to);

          if (!from || !to) {
            return null;
          }

          return (
            <line
              key={edge.id}
              data-testid={`network-edge-${edge.id}`}
              x1={from.x + NODE_WIDTH}
              y1={from.y + NODE_HEIGHT / 2}
              x2={to.x}
              y2={to.y + NODE_HEIGHT / 2}
              className={edge.kind === "selects" ? styles.edgeDashed : styles.edge}
            >
              <title>{`${edge.from} ${edge.kind} ${edge.to} (${edge.evidence})`}</title>
            </line>
          );
        })}
        {positioned.map(({ node, x, y }) => (
          <g
            key={node.id}
            data-testid={`network-node-${node.id}`}
            data-verdict={node.verdict.level}
            transform={`translate(${x}, ${y})`}
            onClick={onSelectNode ? () => onSelectNode(node) : undefined}
          >
            <title>{`${node.id}: ${node.verdict.level} - ${node.verdict.message}`}</title>
            <rect width={NODE_WIDTH} height={NODE_HEIGHT} className={styles[node.verdict.level]} />
            <text x={8} y={20} className={styles.nodeTitle}>
              {`${node.kind} ${node.namespace}/${node.name}`}
            </text>
            <text x={8} y={40} className={styles.nodeDetail}>
              {`${node.verdict.level}: ${node.verdict.message}`}
            </text>
          </g>
        ))}
      </svg>
      <ul data-testid="network-topology-summary">
        {summary.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
});
