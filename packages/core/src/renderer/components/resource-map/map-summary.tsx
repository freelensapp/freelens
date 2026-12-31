/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { GraphView } from "./select-view";
import type { MapData } from "./use-map-data";

export interface MapSummaryProps {
  readonly data: MapData;
  readonly view: GraphView;
  /** The map shows the namespaces that the user selects. */
  readonly followsSelection: boolean;
  /** How many objects are of the kinds that the user hid. */
  readonly hiddenCount: number;
  /** How many nodes are not on the map yet, as their places are on their way. */
  readonly placingCount: number;
  /** How many objects do not exist or have nothing connected where something should be. */
  readonly toCheckCount: number;
  /** Narrows the map down to them. */
  readonly onShowToCheck: () => void;
  /** Narrows the map down to the objects with a problem that it has no room for. */
  readonly onShowProblems: () => void;
  readonly "data-testid": string;
}

const countOf = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** Says how many objects the map stands for, how many it leaves out or hides, and what could not be listed. */
export const MapSummary = ({
  data,
  view,
  followsSelection,
  hiddenCount,
  placingCount,
  toCheckCount,
  onShowToCheck,
  onShowProblems,
  "data-testid": testId,
}: MapSummaryProps) => {
  const { total, omitted, omittedProblems } = view;
  const canSelectFewer =
    followsSelection && new Set([...data.graph.nodes.values()].flatMap(({ namespace }) => namespace ?? [])).size > 1;
  const waysToSeeAll = canSelectFewer ? "hide some kinds or select fewer namespaces" : "hide some kinds";

  return (
    <p className="summary" data-testid={testId}>
      {!data.isLoading && countOf(total, "object")}
      {omitted > 0 && `, ${omitted} not shown: ${waysToSeeAll} to see them`}
      {hiddenCount > 0 && `, ${hiddenCount} hidden`}
      {placingCount > 0 && `, placing ${placingCount}`}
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
      {toCheckCount > 0 && (
        <button
          type="button"
          className="warning"
          title="Show what does not exist or has nothing connected where something should be"
          onClick={onShowToCheck}
          data-testid={`${testId}-to-check`}
        >
          {`${toCheckCount} to check`}
        </button>
      )}
      {data.failedKinds.length > 0 && (
        <span className="warning">{`Could not list: ${data.failedKinds.join(", ")}`}</span>
      )}
    </p>
  );
};
