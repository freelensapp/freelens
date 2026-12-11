/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observer } from "mobx-react";
import styles from "./view-mode-toggle.module.scss";

export type NetworkViewMode = "list" | "map";

export function parseNetworkViewMode(value: unknown): NetworkViewMode {
  return value === "map" ? "map" : "list";
}

export interface ViewModeToggleProps {
  mode: NetworkViewMode;
  onChange: (mode: NetworkViewMode) => void;
}

/**
 * The legacy list and the map are two renderings of the same objects, so
 * the toggle only changes presentation. The active mode is exposed with
 * `aria-pressed` and a test id, never by color alone.
 */
export const ViewModeToggle = observer(({ mode, onChange }: ViewModeToggleProps) => (
  <div className={styles.toggle} role="group" aria-label="View mode" data-testid="network-view-mode-toggle">
    <button
      type="button"
      className={mode === "list" ? styles.active : undefined}
      aria-pressed={mode === "list"}
      data-testid="network-view-mode-list"
      onClick={() => onChange("list")}
    >
      List
    </button>
    <button
      type="button"
      className={mode === "map" ? styles.active : undefined}
      aria-pressed={mode === "map"}
      data-testid="network-view-mode-map"
      onClick={() => onChange("map")}
    >
      Map
    </button>
  </div>
));
