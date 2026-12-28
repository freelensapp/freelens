/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { Select, type SelectOption } from "../select";

import type { ResourceMapGroupBy } from "./grouping";

export interface MapToolbarProps {
  /** What the map is narrowed down to. */
  readonly narrowedTo?: string;
  readonly onShowWholeMap: () => void;
  /** The labels that the map can be grouped by. */
  readonly labels: readonly string[];
  readonly groupBy: ResourceMapGroupBy;
  readonly onGroupBy: (groupBy: ResourceMapGroupBy) => void;
  /** Set when the user opened something. */
  readonly onCollapseAll?: () => void;
  readonly onZoom: (factor: number) => void;
  readonly onFit: () => void;
  readonly "data-testid": string;
}

const zoomStep = 1.2;

export const MapToolbar = ({
  narrowedTo,
  onShowWholeMap,
  labels,
  groupBy,
  onGroupBy,
  onCollapseAll,
  onZoom,
  onFit,
  "data-testid": testId,
}: MapToolbarProps) => {
  const options: SelectOption<ResourceMapGroupBy>[] = [
    { value: "none", label: "No groups" },
    { value: "namespace", label: "Namespace" },
    ...labels.map((label) => ({ value: `label:${label}` as const, label })),
  ];

  return (
    <div className="toolbar" data-testid={testId}>
      {narrowedTo && (
        <button
          type="button"
          className="filter active"
          title="Show the whole map"
          onClick={onShowWholeMap}
          data-testid={`${testId}-whole-map`}
        >
          <span className="object">{narrowedTo}</span>
          <Icon material="close" smallest />
        </button>
      )}
      <Select<ResourceMapGroupBy, SelectOption<ResourceMapGroupBy>, false>
        id={`${testId}-group-by`}
        className="group-by"
        aria-label="Group by"
        themeName="lens"
        isSearchable={false}
        options={options}
        value={groupBy}
        onChange={(option) => option && onGroupBy(option.value)}
      />
      {onCollapseAll && (
        <Icon
          material="unfold_less"
          small
          tooltip="Collapse all"
          onClick={onCollapseAll}
          data-testid={`${testId}-collapse-all`}
        />
      )}
      <Icon material="add" small tooltip="Zoom in" onClick={() => onZoom(zoomStep)} />
      <Icon material="remove" small tooltip="Zoom out" onClick={() => onZoom(1 / zoomStep)} />
      <Icon material="fit_screen" small tooltip="Fit" onClick={onFit} />
    </div>
  );
};
