/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { IComputedValue } from "mobx";

import type { LensRendererExtension } from "../../extensions/lens-renderer-extension";
import type { KubeApiResourceDescriptor } from "../rbac";

export const frontEndRouteInjectionToken = getInjectionToken<Route<unknown>>({
  id: "front-end-route-injection-token",
});

export interface Route<TParameter = void> {
  path: string;
  clusterFrame: boolean;
  isEnabled: IComputedValue<boolean>;
  extension?: LensRendererExtension;

  /**
   * The Kubernetes API resource that the page lists, for a page that lists one kind of resource.
   * Its sidebar item names the same one, which the command palette finds the page by.
   */
  readonly resource?: KubeApiResourceDescriptor;

  readonly parameterSignature?: TParameter;
}
