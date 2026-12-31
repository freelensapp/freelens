/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { compareStructural, runInAction } from "mobx";

/**
 * Makes `target` equal to `source`. A value that is equal already is left alone, so what observes it is not told about a
 * change: a sync brings all the values in new objects, also when only one of them changed.
 */
export function replaceObservableObject<Key extends string | number | symbol>(
  target: Partial<Record<Key, unknown>>,
  source: Partial<Record<Key, unknown>>,
): void {
  runInAction(() => {
    for (const key in target) {
      if (!(key in source)) {
        delete target[key];
      }
    }

    for (const key in source) {
      if (!(key in target) || !compareStructural(target[key], source[key])) {
        target[key] = source[key];
      }
    }
  });
}
