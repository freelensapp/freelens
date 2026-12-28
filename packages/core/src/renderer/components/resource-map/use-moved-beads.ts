/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useState } from "react";
import { type MovedBeads, noMovedBeads } from "./moved-beads";

/**
 * Where the user dragged beads to, for as long as the map is open. The whole map and each narrowed one have places of
 * their own, told apart by the key.
 */
export const useMovedBeads = (key: string) => {
  const [moves, setMoves] = useState<ReadonlyMap<string, MovedBeads>>(new Map());
  const [resets, setResets] = useState(0);

  return {
    moved: moves.get(key) ?? noMovedBeads,
    /** Changes when the beads go back to where the layout puts them. */
    resets,
    move: (change: (moved: MovedBeads) => MovedBeads) =>
      setMoves((current) => new Map(current).set(key, change(current.get(key) ?? noMovedBeads))),
    /** Puts the beads of this map back. */
    reset: () => {
      setMoves((current) => new Map([...current].filter(([other]) => other !== key)));
      setResets((count) => count + 1);
    },
    /** Forgets the places on all the maps, which mean nothing on one that looks different. */
    forget: () => {
      setMoves(new Map());
      setResets((count) => count + 1);
    },
  };
};
