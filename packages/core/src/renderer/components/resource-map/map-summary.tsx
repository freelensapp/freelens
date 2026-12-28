/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { GraphView } from "./select-view";
import type { MapData } from "./use-map-data";

export interface MapSummaryProps {
  readonly data: MapData;
  readonly view: GraphView;
  readonly "data-testid": string;
}

const countOf = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** Says how many objects the map stands for, how many it leaves out and what could not be listed. */
export const MapSummary = ({ data, view, "data-testid": testId }: MapSummaryProps) => {
  const { total, omitted, omittedProblems } = view;
  const hasSeveralNamespaces =
    new Set([...data.graph.nodes.values()].flatMap(({ namespace }) => namespace ?? [])).size > 1;

  return (
    <p className="summary" data-testid={testId}>
      {!data.isLoading && countOf(total, "object")}
      {omitted > 0 && `, ${omitted} not shown${hasSeveralNamespaces ? ": select fewer namespaces to see them" : ""}`}
      {omittedProblems.length > 0 && (
        <span className="warning">{`${omittedProblems.length} with problems not shown`}</span>
      )}
      {data.failedKinds.length > 0 && (
        <span className="warning">{`Could not list: ${data.failedKinds.join(", ")}`}</span>
      )}
    </p>
  );
};
