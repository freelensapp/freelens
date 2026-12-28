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
  const [resetKey, setResetKey] = useState<string>();
  const moved = moves.get(key) ?? noMovedBeads;
  const isResetting = resetKey === key;

  return {
    moved,
    /** The beads that a layout has to leave where they are. */
    pinned: isResetting ? noMovedBeads : moved,
    /** The beads of this map go back, but there is no layout yet that says where to. */
    isResetting,
    /** Changes when the beads go back to where the layout puts them. */
    resets,
    move: (change: (moved: MovedBeads) => MovedBeads) =>
      setMoves((current) => new Map(current).set(key, change(current.get(key) ?? noMovedBeads))),
    /** Asks for a layout that puts the beads of this map back. They stay until it is there. */
    reset: () => {
      setResetKey(key);
      setResets((count) => count + 1);
    },
    /** Keeps the beads where they are after all. */
    cancelReset: () => setResetKey(undefined),
    finishReset: () => {
      setMoves((current) => new Map([...current].filter(([other]) => other !== key)));
      setResetKey(undefined);
    },
    /** Forgets the places on all the maps, which mean nothing on one that looks different. */
    forget: () => {
      setMoves(new Map());
      setResetKey(undefined);
      setResets((count) => count + 1);
    },
  };
};
