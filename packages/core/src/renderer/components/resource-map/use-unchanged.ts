/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { compareStructural } from "mobx";
import { useEffect, useMemo, useRef } from "react";

/**
 * Gives the elements that did not change as the same objects as before. React Flow renders and measures every new
 * object again, and a change in the cluster makes all of them new.
 */
export const useUnchanged = <T extends { id: string }>(items: T[]): T[] => {
  const previous = useRef<ReadonlyMap<string, T>>(new Map());
  const kept = useMemo(
    () =>
      items.map((item) => {
        const before = previous.current.get(item.id);

        return before && compareStructural(before, item) ? before : item;
      }),
    [items],
  );

  useEffect(() => {
    previous.current = new Map(kept.map((item) => [item.id, item]));
  }, [kept]);

  return kept;
};
