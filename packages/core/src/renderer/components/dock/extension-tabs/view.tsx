/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { toJS } from "mobx";
import { observer } from "mobx-react";
import { useState } from "react";
import findExtensionDockTabKindInjectable from "./find-extension-dock-tab-kind.injectable";
import styles from "./view.module.scss";

import type { DockTab } from "../dock/store";
import type { ExtensionDockTabKind } from "./extension-dock-tab-kind-injection-token";

interface Dependencies {
  findKind: (tab: DockTab) => ExtensionDockTabKind | undefined;
}

export interface ExtensionTabProps {
  tab: DockTab;
}

const NonInjectedExtensionTab = observer(({ tab, findKind }: ExtensionTabProps & Dependencies) => {
  const kind = findKind(tab);
  // The params of a tab never change, but the storage replaces their object on any change of the dock.
  const [params] = useState(() => toJS(tab.params) ?? {});

  // The tab stays while its extension or its kind is disabled or is being loaded, with whatever the extension keeps for it.
  return (
    <div className={styles.extensionTab}>
      {kind ? (
        <kind.components.Content tabId={tab.id} params={params} />
      ) : (
        <div className={styles.unavailable}>The content of this tab is not available.</div>
      )}
    </div>
  );
});

export const ExtensionTab = withInjectables<Dependencies, ExtensionTabProps>(NonInjectedExtensionTab, {
  getProps: (di, props) => ({ ...props, findKind: di.inject(findExtensionDockTabKindInjectable) }),
});
