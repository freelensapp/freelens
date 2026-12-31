/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { DiContainerForInjection } from "@ogre-tools/injectable";

export interface Feature {
  id: string;
  register: (di: DiContainerForInjection) => void;
  dependencies?: Feature[];
}

export interface GetFeatureArgs extends Feature {}

export const getFeature = (getFeatureArgs: GetFeatureArgs): Feature => getFeatureArgs;
