/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { useId } from "react";
import { Checkbox } from "../checkbox";

import type { ShownKind } from "./shown-kinds";

export interface MapKindFilterProps {
  readonly kinds: readonly ShownKind[];
  /** The keys of the kinds that the user hid. */
  readonly hidden: ReadonlySet<string>;
  /** The keys of the kinds of the objects that the map is about, which stay. */
  readonly required: ReadonlySet<string>;
  readonly onChange: (hidden: ReadonlySet<string>) => void;
  readonly "data-testid": string;
}

/** The list of the kinds on a map, to hide some of them. */
export const MapKindFilter = ({ kinds, hidden, required, onChange, "data-testid": testId }: MapKindFilterProps) => {
  const id = useId();
  const hiddenCount = kinds.filter(({ key }) => hidden.has(key)).length;
  const toggle = (key: string) => {
    const next = new Set(hidden);

    if (!next.delete(key)) next.add(key);

    onChange(next);
  };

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
              disabled={required.has(key)}
              onChange={() => toggle(key)}
            />
          </div>
        ))}
        <button type="button" className="all" disabled={hiddenCount === 0} onClick={() => onChange(new Set())}>
          Show all
        </button>
      </div>
    </>
  );
};
