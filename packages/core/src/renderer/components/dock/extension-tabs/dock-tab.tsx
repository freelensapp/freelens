/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { DockTab } from "../dock-tab";
import findExtensionDockTabKindInjectable from "./find-extension-dock-tab-kind.injectable";

import type { DockTab as DockTabModel } from "../dock/store";
import type { ExtensionDockTabKind } from "./extension-dock-tab-kind-injection-token";

interface Dependencies {
  findKind: (tab: DockTabModel) => ExtensionDockTabKind | undefined;
}

export interface ExtensionDockTabProps {
  value: DockTabModel;
}

const NonInjectedExtensionDockTab = observer(({ value, findKind }: ExtensionDockTabProps & Dependencies) => {
  const Icon = findKind(value)?.components.Icon;

  return <DockTab value={value} icon={Icon ? <Icon tabId={value.id} /> : "extension"} />;
});

export const ExtensionDockTab = withInjectables<Dependencies, ExtensionDockTabProps>(NonInjectedExtensionDockTab, {
  getProps: (di, props) => ({ ...props, findKind: di.inject(findExtensionDockTabKindInjectable) }),
});
