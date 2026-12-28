/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { GraphView } from "./select-view";
import type { MapData } from "./use-map-data";

export interface MapSummaryProps {
  readonly data: MapData;
  readonly view: GraphView;
  /** How many objects are of the kinds that the user hid. */
  readonly hiddenCount: number;
  /** Narrows the map down to the objects with a problem that it has no room for. */
  readonly onShowProblems: () => void;
  readonly "data-testid": string;
}

const countOf = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** Says how many objects the map stands for, how many it leaves out or hides, and what could not be listed. */
export const MapSummary = ({ data, view, hiddenCount, onShowProblems, "data-testid": testId }: MapSummaryProps) => {
  const { total, omitted, omittedProblems } = view;
  const hasSeveralNamespaces =
    new Set([...data.graph.nodes.values()].flatMap(({ namespace }) => namespace ?? [])).size > 1;
  const waysToSeeAll = hasSeveralNamespaces ? "hide some kinds or select fewer namespaces" : "hide some kinds";

  return (
    <p className="summary" data-testid={testId}>
      {!data.isLoading && countOf(total, "object")}
      {omitted > 0 && `, ${omitted} not shown: ${waysToSeeAll} to see them`}
      {hiddenCount > 0 && `, ${hiddenCount} hidden`}
      {omittedProblems.length > 0 && (
        <button
          type="button"
          className="warning"
          title="Show the objects with problems that the map has no room for"
          onClick={onShowProblems}
          data-testid={`${testId}-problems`}
        >
          {`${omittedProblems.length} with problems not shown`}
        </button>
      )}
      {data.failedKinds.length > 0 && (
        <span className="warning">{`Could not list: ${data.failedKinds.join(", ")}`}</span>
      )}
    </p>
  );
};
