/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { overrideSideEffectsWithFakes } from "./src/test-utils/override-side-effects-with-fakes";

export { applicationFeatureForElectronMain } from "./src/feature";
export * from "./src/start-application/time-slots";

export const testUtils = { overrideSideEffectsWithFakes };
