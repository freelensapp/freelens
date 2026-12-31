/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { useId } from "react";
import { Checkbox } from "../checkbox";

import type { KindChoice } from "./kind-choice";
import type { ShownKind } from "./shown-kinds";

export interface MapKindFilterProps {
  readonly kinds: readonly ShownKind[];
  readonly choice: KindChoice;
  /** The keys of the kinds of the objects that the map is about, which stay. */
  readonly required: ReadonlySet<string>;
  readonly "data-testid": string;
}

/** The list of the kinds on a map, to hide some of them. */
export const MapKindFilter = ({ kinds, choice, required, "data-testid": testId }: MapKindFilterProps) => {
  const id = useId();
  const { hidden, toggle, showAll } = choice;
  const hiddenCount = kinds.filter(({ key }) => hidden.has(key)).length;

  return (
    <>
      <button
        type="button"
        className={cssNames("filter", { active: hiddenCount > 0 })}
        popoverTarget={id}
        title="Choose the kinds on the map"
        data-testid={testId}
      >
        {hiddenCount > 0 ? `Kinds: ${hiddenCount} hidden` : "Kinds"}
        <Icon material="expand_more" smallest />
      </button>
      <div id={id} popover="auto" className="ResourceMapKinds" data-testid={`${testId}-list`}>
        {kinds.map(({ key, kind, apiVersion, count }) => (
          <div key={key} title={apiVersion}>
            <Checkbox
              label={`${kind} (${count})`}
              value={!hidden.has(key)}
              // The choice is shared by the clusters, so the kind can have been hidden on the map of another one.
              disabled={required.has(key) && !hidden.has(key)}
              onChange={() => toggle(key)}
            />
          </div>
        ))}
        <button
          type="button"
          className="all"
          disabled={hiddenCount === 0}
          onClick={() => showAll(kinds.map(({ key }) => key))}
        >
          Show all
        </button>
      </div>
    </>
  );
};
