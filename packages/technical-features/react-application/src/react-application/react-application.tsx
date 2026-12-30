/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import { DiContextProvider } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { ReactApplicationContent } from "./react-application-content";
import {
  ReactApplicationHigherOrderComponent,
  reactApplicationHigherOrderComponentInjectionToken,
} from "./react-application-higher-order-component-injection-token";

import type { DiContainerForInjection } from "@ogre-tools/injectable";

interface ReactApplicationProps {
  di: DiContainerForInjection;
}

const render = (components: ReactApplicationHigherOrderComponent[]) => {
  const [Component, ...rest] = components;

  if (!Component) {
    return null;
  }

  return <Component>{render(rest)}</Component>;
};

export const ReactApplication = observer(({ di }: ReactApplicationProps) => {
  const computedInjectMany = di.inject(computedInjectManyInjectionToken);

  const higherOrderComponents = computedInjectMany(reactApplicationHigherOrderComponentInjectionToken);

  const Components = [...higherOrderComponents.get(), ReactApplicationContent];

  return <DiContextProvider value={di}>{render(Components)}</DiContextProvider>;
});
