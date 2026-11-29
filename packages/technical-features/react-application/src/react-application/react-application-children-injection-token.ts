/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { IComputedValue } from "mobx";
import type React from "react";

export interface ReactApplicationChildren {
  id: string;
  Component: React.ComponentType;
  enabled: IComputedValue<boolean>;
}

export const reactApplicationChildrenInjectionToken = getInjectionToken<ReactApplicationChildren>({
  id: "react-application-children-injection-token",
});
