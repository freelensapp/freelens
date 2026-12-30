/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useState } from "react";

/** The kinds that the user hides on a map. */
export interface KindChoice {
  /** The keys of the kinds, which are not all on the map. */
  readonly hidden: ReadonlySet<string>;
  /** Hides a kind, or shows it again. */
  readonly toggle: (key: string) => void;
  /** Shows all of the kinds that are on the map, whose keys it gets. */
  readonly showAll: (keysOnMap: readonly string[]) => void;
}

/** A choice that is gone when the map closes. */
export const useKindChoice = (): KindChoice => {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  return {
    hidden,
    toggle: (key) => setHidden((current) => current.symmetricDifference(new Set([key]))),
    showAll: () => setHidden(new Set()),
  };
};
