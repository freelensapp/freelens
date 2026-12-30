/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useCallback, useRef } from "react";
import { narrowsMap, opensDetails, type ResourceMapObjectClick } from "./object-click";

import type { MouseEvent } from "react";

import type { ViewNode } from "./select-view";
import type { GraphNode } from "./types";

export interface MapClicksParams {
  readonly onObjectClick: ResourceMapObjectClick;
  /** The id of the object that the map is narrowed down to. */
  readonly focusedId?: string;
  /** An object that was found by its name comes without a click on it. */
  readonly onNarrow: (objectId: string, event?: MouseEvent) => void;
  readonly onExpand: (node: ViewNode) => void;
  readonly onShowDetails: (selfLink: string | undefined) => void;
}

/** What the clicks on the cards of a map do, and the choice of an object that need not be on it. */
export const useMapClicks = (params: MapClicksParams) => {
  const latest = useRef(params);
  /**
   * What the first click of a double click was on, when it changed the map. The second one belongs to it too, although
   * another object can be under the pointer by then.
   */
  const changedBy = useRef<Pick<ViewNode, "type" | "selfLink">>(undefined);

  latest.current = params;

  // It stays the same function, as every card would be rendered again for a new one.
  const onSelect = useCallback((event: MouseEvent, node: ViewNode) => {
    const { onObjectClick, focusedId, onNarrow, onExpand, onShowDetails } = latest.current;

    // An open details drawer closes on a click outside it, unless the click is marked as handled.
    event.preventDefault();

    if (node.type !== "object") {
      changedBy.current = node;
      onExpand(node);
    } else if (narrowsMap(onObjectClick) && node.id !== focusedId) {
      changedBy.current = node;
      onNarrow(node.id, event);
    } else {
      onShowDetails(node.selfLink);
    }
  }, []);

  /** Does what the first click on the object does. The second one of a double click in a list lands on the map too. */
  const onFind = useCallback(({ id, selfLink }: GraphNode) => {
    changedBy.current = { type: "object", selfLink };
    latest.current.onNarrow(id);
  }, []);

  /** For all of the map, as the second click can be anywhere on it. */
  const onClickCapture = (event: MouseEvent) => {
    if (event.detail < 2) changedBy.current = undefined;
    if (!changedBy.current) return;

    event.preventDefault();
    event.stopPropagation();

    const { type, selfLink } = changedBy.current;

    if (event.detail === 2 && type === "object" && selfLink && opensDetails(params.onObjectClick)) {
      params.onShowDetails(selfLink);
    }
  };

  return { onSelect, onFind, onClickCapture };
};
