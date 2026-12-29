/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { DockTab } from "../dock-tab";
import styles from "./dock-tab.module.scss";
import findExtensionDockTabKindInjectable from "./find-extension-dock-tab-kind.injectable";
import notifiedDockTabsInjectable from "./notified-dock-tabs.injectable";

import type { DockTab as DockTabModel } from "../dock/store";
import type { ExtensionDockTabKind } from "./extension-dock-tab-kind-injection-token";
import type { DockTabNotificationLevel, NotifiedDockTabs } from "./notified-dock-tabs.injectable";

interface Dependencies {
  findKind: (tab: DockTabModel) => ExtensionDockTabKind | undefined;
  notifiedTabs: NotifiedDockTabs;
}

export interface ExtensionDockTabProps {
  value: DockTabModel;
}

const notificationLabels: Record<DockTabNotificationLevel, string> = {
  info: "Something new",
  warning: "Warning",
  error: "Needs attention",
};

const NonInjectedExtensionDockTab = observer(
  ({ value, findKind, notifiedTabs }: ExtensionDockTabProps & Dependencies) => {
    const Icon = findKind(value)?.components.Icon;
    const level = notifiedTabs.getLevel(value.id);

    return (
      <DockTab
        value={value}
        icon={Icon ? <Icon tabId={value.id} /> : "extension"}
        moreActions={
          level && (
            <span
              className={cssNames(styles.notification, styles[level])}
              role="img"
              aria-label={notificationLabels[level]}
              data-testid={`dock-tab-notification-for-${value.id}`}
            />
          )
        }
      />
    );
  },
);

export const ExtensionDockTab = withInjectables<Dependencies, ExtensionDockTabProps>(NonInjectedExtensionDockTab, {
  getProps: (di, props) => ({
    ...props,
    findKind: di.inject(findExtensionDockTabKindInjectable),
    notifiedTabs: di.inject(notifiedDockTabsInjectable),
  }),
});
