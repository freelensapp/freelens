/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { memo, useMemo, useState } from "react";
import { Select, type SelectOption } from "../select";
import { findObjects, objectIndexOf } from "./find-objects";
import { kindKeyOf } from "./kind-key";
import { statusOf } from "./map-node";

import type { GraphNode, ResourceGraph } from "./types";

export interface MapFinderProps {
  /** Everything that the map has loaded, and not only what it is narrowed down to. */
  readonly graph: ResourceGraph;
  /** The kinds that only connect others, which are never on the map. */
  readonly hiddenKinds: ReadonlySet<string>;
  /** The keys of the kinds that the user hid. */
  readonly filteredKinds: ReadonlySet<string>;
  /** The ids of the objects that are left out. */
  readonly excluded: ReadonlySet<string>;
  /** The letters of the beads that the kinds give, by the keys of the kinds. */
  readonly shortNames: ReadonlyMap<string, string>;
  readonly onFind: (object: GraphNode) => void;
  readonly "data-testid": string;
}

/** More than anyone reads through, and few enough to be drawn with every key. */
const maxListed = 50;

const components = {
  DropdownIndicator: () => <Icon material="search" small />,
};

/**
 * The field that finds an object by its kind and its name, whether it is shown or not. It keeps what the user types to
 * itself, so that a key does not render the map, and a map that renders again leaves an open list alone.
 */
export const MapFinder = memo(
  ({ graph, hiddenKinds, filteredKinds, excluded, shortNames, onFind, "data-testid": testId }: MapFinderProps) => {
    const [text, setText] = useState("");
    const [isOpen, setOpen] = useState(false);
    // The cluster changes the graph all the time, and most of the time nobody looks for anything.
    const index = useMemo(
      () => (isOpen ? objectIndexOf({ graph, hiddenKinds, excluded, shortNames }) : []),
      [isOpen, graph, hiddenKinds, excluded, shortNames],
    );
    const { found, count } = useMemo(() => findObjects(index, text, maxListed), [index, text]);
    /**
     * The Select stays on an option for as long as it is the same object. That keeps the choice in place while the
     * cluster changes, and new options for each text put it on the best match.
     */
    const known = useMemo(() => new Map<string, SelectOption<string>>(), [text]);
    const options = found.map(({ id, kind, name, namespace }) => {
      const option = known.get(id) ?? { value: id, label: [`${kind} ${name}`, namespace].filter(Boolean).join(", ") };

      known.set(id, option);

      return option;
    });
    const more = count > found.length ? `First ${found.length} of ${count}, type more to find the others` : undefined;

    return (
      <Select<string, SelectOption<string>, false>
        id={testId}
        className="find"
        menuClass="ResourceMapMatches"
        aria-label="Find an object"
        placeholder="Find an object"
        themeName="lens"
        // Nothing is chosen for longer than it takes to narrow the map down, and the same object can be chosen again.
        value={null}
        options={more ? [{ label: more, options }] : options}
        filterOption={null}
        // Leaving the field chooses nothing.
        tabSelectsValue={false}
        components={components}
        formatOptionLabel={({ value }) => {
          const node = graph.nodes.get(value);
          const placeholder = node?.placeholder && statusOf(node);

          return (
            node && (
              <span className="match" title={node.apiVersion}>
                <span className="kind">{node.kind}</span>
                <span className="name">{node.name}</span>
                {node.namespace && <span className="namespace">{node.namespace}</span>}
                {placeholder && <span className={cssNames("note", node.placeholder)}>{placeholder}</span>}
                {filteredKinds.has(kindKeyOf(node)) && <span className="note">Hidden kind</span>}
              </span>
            )
          );
        }}
        noOptionsMessage={() => "No object found"}
        screenReaderStatus={() => more ?? `${count} found`}
        onInputChange={(next) => setText(next)}
        onMenuOpen={() => setOpen(true)}
        onMenuClose={() => setOpen(false)}
        onChange={(option) => {
          const node = option && graph.nodes.get(option.value);

          if (node) onFind(node);
        }}
      />
    );
  },
);
