/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type BeadGroup, placeBeadGroup } from "./bead-layout";

import type { PlacedGroup } from "./bead-worker";

// Every group is sent when it is ready, so that those before it are not lost when the worker is stopped.
self.onmessage = ({ data: groups }: MessageEvent<readonly BeadGroup[]>) => {
  for (const group of groups) {
    self.postMessage({ key: group.key, block: placeBeadGroup(group) } satisfies PlacedGroup);
  }
};
