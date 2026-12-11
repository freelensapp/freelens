/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "@testing-library/jest-dom/vitest";

import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { MapErrorBoundary } from "./map-error-boundary";
import { layoutNetworkGraph, NetworkTopologyMap } from "./network-topology-map";
import { parseNetworkViewMode, ViewModeToggle } from "./view-mode-toggle";

import type { NetworkGraph } from "@freelensapp/kube-object";

import type { DiRender } from "../test-utils/renderFor";

const graph: NetworkGraph = {
  nodes: [
    {
      id: "Service/default/web",
      kind: "Service",
      namespace: "default",
      name: "web",
      verdict: { level: "error", message: "0 of 1 endpoints are ready" },
      details: ["Type ClusterIP"],
    },
    {
      id: "EndpointSlice/default/web-abc",
      kind: "EndpointSlice",
      namespace: "default",
      name: "web-abc",
      verdict: { level: "error", message: "0 of 1 endpoints are ready" },
      details: ["Address type IPv4"],
    },
    {
      id: "Pod/default/web-1",
      kind: "Pod",
      namespace: "default",
      name: "web-1",
      verdict: { level: "ok", message: "Running" },
      details: ["Node node-1"],
    },
  ],
  edges: [
    {
      id: "Service/default/web->EndpointSlice/default/web-abc",
      from: "Service/default/web",
      to: "EndpointSlice/default/web-abc",
      kind: "is backed by",
      evidence: "EndpointSlice service-name label or owner reference",
    },
  ],
};

describe("network topology", () => {
  let render: DiRender;

  beforeEach(() => {
    render = renderFor(getDiForUnitTesting());
  });

  it("renders every node with its verdict in text, and the same facts as a summary list", () => {
    render(<NetworkTopologyMap graph={graph} />);

    expect(screen.getByTestId("network-node-Service/default/web")).toHaveAttribute("data-verdict", "error");
    expect(screen.getByTestId("network-topology-summary")).toHaveTextContent(
      "Service/default/web: error - 0 of 1 endpoints are ready",
    );
    expect(screen.getByTestId("network-topology-summary")).toHaveTextContent(
      "Service/default/web is backed by EndpointSlice/default/web-abc",
    );
  });

  it("lays columns out deterministically in Service, EndpointSlice, Pod order", () => {
    const { positioned } = layoutNetworkGraph(graph);

    expect(positioned.map(({ node, x }) => `${node.kind}@${x}`)).toEqual([
      "Service@10",
      "EndpointSlice@300",
      "Pod@590",
    ]);
  });

  it("toggle exposes the active mode with aria-pressed and flips to map", () => {
    const onChange = vi.fn();

    render(<ViewModeToggle mode="list" onChange={onChange} />);

    expect(screen.getByTestId("network-view-mode-list")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("network-view-mode-map")).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByTestId("network-view-mode-map"));

    expect(onChange).toHaveBeenCalledWith("map");
  });

  it("parses only an explicit map value, everything else is the legacy list", () => {
    expect(parseNetworkViewMode("map")).toBe("map");
    expect(parseNetworkViewMode("list")).toBe("list");
    expect(parseNetworkViewMode(undefined)).toBe("list");
    expect(parseNetworkViewMode("nonsense")).toBe("list");
  });

  it("falls back to the list with a visible note when the map throws", () => {
    const Broken = () => {
      throw new Error("boom");
    };
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <MapErrorBoundary fallback={<div data-testid="legacy-list">legacy</div>}>
        <Broken />
      </MapErrorBoundary>,
    );

    expect(screen.getByTestId("network-map-error")).toHaveTextContent("Showing the list instead");
    expect(screen.getByTestId("legacy-list")).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});
