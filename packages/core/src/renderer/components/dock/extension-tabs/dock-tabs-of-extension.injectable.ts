/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import hostedClusterIdInjectable from "../../../cluster-frame-context/hosted-cluster-id.injectable";
import { TabKind } from "../dock/store";
import dockStoreInjectable from "../dock/store.injectable";

import type { DockTab, TabId } from "../dock/store";
import type { DockTabRegistration } from "./dock-tab-registration";

/**
 * An open tab of an extension.
 */
export interface ExtensionDockTab {
  id: TabId;
  /** The `id` of its `dockTabs` registration. */
  registrationId: string;
  title: string;
  /** Whether it is the selected tab of the dock. The dock can be closed all the same. */
  selected: boolean;
}

export interface DockTabsOfExtension {
  open: (registration: Pick<DockTabRegistration, "id" | "title">, title?: string) => TabId;
  get: () => ExtensionDockTab[];
  select: (tabId: TabId) => void;
  rename: (tabId: TabId, title: string) => void;
  close: (tabId: TabId) => void;
}

/**
 * The dock as one extension reaches it: it sees its own tabs only.
 */
const dockTabsOfExtensionInjectable = getInjectable({
  id: "dock-tabs-of-extension",

  instantiate: (di) => {
    // Asked for on use: every extension gets this in the root frame too, which has no dock.
    const getDockStore = () => {
      if (!di.inject(hostedClusterIdInjectable)) {
        throw new Error("The dock and its tabs exist only in a cluster frame");
      }

      return di.inject(dockStoreInjectable);
    };

    return (extensionId: string): DockTabsOfExtension => {
      const isOwn = (tab: DockTab | undefined) => tab?.kind === TabKind.EXTENSION && tab.extensionId === extensionId;
      const ownTabs = () => getDockStore().tabs.filter(isOwn);
      const forOwnTab = (tabId: TabId, action: (dockStore: ReturnType<typeof getDockStore>) => void) => {
        const dockStore = getDockStore();

        if (isOwn(dockStore.getTabById(tabId))) {
          action(dockStore);
        }
      };

      const getNumberedTitle = (title: string) => {
        const titles = new Set(ownTabs().map((tab) => tab.title));

        if (!titles.has(title)) return title;

        for (let number = 2; ; number++) {
          if (!titles.has(`${title} (${number})`)) return `${title} (${number})`;
        }
      };

      return {
        open: (registration, title) =>
          getDockStore().createTab(
            {
              kind: TabKind.EXTENSION,
              title: title ?? getNumberedTitle(registration.title),
              extensionId,
              registrationId: registration.id,
            },
            false,
          ).id,
        get: () => {
          const { selectedTabId } = getDockStore();

          return ownTabs().map(({ id, registrationId, title }) => ({
            id,
            registrationId,
            title,
            selected: id === selectedTabId,
          }));
        },
        select: (tabId) =>
          forOwnTab(tabId, (dockStore) => {
            dockStore.selectTab(tabId);
            dockStore.open();
          }),
        rename: (tabId, title) => forOwnTab(tabId, (dockStore) => dockStore.renameTab(tabId, title)),
        close: (tabId) => forOwnTab(tabId, (dockStore) => dockStore.closeTab(tabId)),
      };
    };
  },
});

export default dockTabsOfExtensionInjectable;
