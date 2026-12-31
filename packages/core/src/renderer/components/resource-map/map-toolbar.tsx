/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { Select, type SelectOption } from "../select";
import { MapFinder, type MapFinderProps } from "./map-finder";
import { MapKindFilter, type MapKindFilterProps } from "./map-kind-filter";

import type { ResourceMapGroupBy } from "./grouping";
import type { ResourceMapStyle } from "./layout";

export interface MapToolbarProps {
  /** What the map is narrowed down to. */
  readonly narrowedTo?: string;
  readonly onShowWholeMap: () => void;
  /** Set when the map can be narrowed down to an object. */
  readonly finder?: Omit<MapFinderProps, "data-testid">;
  readonly kindFilter: Omit<MapKindFilterProps, "data-testid">;
  readonly style: ResourceMapStyle;
  readonly onStyle: (style: ResourceMapStyle) => void;
  /** The labels that the map can be grouped by. */
  readonly labels: readonly string[];
  readonly groupBy: ResourceMapGroupBy;
  readonly onGroupBy: (groupBy: ResourceMapGroupBy) => void;
  /** Set when the user opened something. */
  readonly onCollapseAll?: () => void;
  /** Set when the user moved beads. */
  readonly onResetLayout?: () => void;
  readonly onZoom: (factor: number) => void;
  readonly onFit: () => void;
  readonly "data-testid": string;
}

const zoomStep = 1.2;

export const MapToolbar = ({
  narrowedTo,
  onShowWholeMap,
  finder,
  kindFilter,
  style,
  onStyle,
  labels,
  groupBy,
  onGroupBy,
  onCollapseAll,
  onResetLayout,
  onZoom,
  onFit,
  "data-testid": testId,
}: MapToolbarProps) => {
  const options: SelectOption<ResourceMapGroupBy>[] = [
    { value: "none", label: "No groups" },
    { value: "namespace", label: "Namespace" },
    ...(style === "beads" ? [{ value: "kind" as const, label: "Kind" }] : []),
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
      {finder && <MapFinder {...finder} data-testid={`${testId}-find`} />}
      <MapKindFilter {...kindFilter} data-testid={`${testId}-kinds`} />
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
      <Icon
        material={style === "cards" ? "bubble_chart" : "view_agenda"}
        small
        tooltip={style === "cards" ? "Show as beads" : "Show as cards"}
        onClick={() => onStyle(style === "cards" ? "beads" : "cards")}
        data-testid={`${testId}-style`}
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
      {onResetLayout && (
        <Icon
          material="restart_alt"
          small
          tooltip="Reset layout"
          onClick={onResetLayout}
          data-testid={`${testId}-reset-layout`}
        />
      )}
      <Icon material="add" small tooltip="Zoom in" onClick={() => onZoom(zoomStep)} />
      <Icon material="remove" small tooltip="Zoom out" onClick={() => onZoom(1 / zoomStep)} />
      <Icon material="fit_screen" small tooltip="Fit" onClick={onFit} />
    </div>
  );
};
