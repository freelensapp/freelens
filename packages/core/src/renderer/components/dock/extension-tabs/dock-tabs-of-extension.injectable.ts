/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { compareStructural, computed, toJS } from "mobx";
import hostedClusterIdInjectable from "../../../cluster-frame-context/hosted-cluster-id.injectable";
import { TabKind } from "../dock/store";
import dockStoreInjectable from "../dock/store.injectable";
import notifiedDockTabsInjectable from "./notified-dock-tabs.injectable";

import type { JsonObject } from "@freelensapp/type-fest";

import type { DockTab, TabId } from "../dock/store";
import type { DockTabRegistration } from "./dock-tab-registration";
import type { DockTabNotificationLevel } from "./notified-dock-tabs.injectable";

/**
 * An open tab of an extension.
 */
export interface ExtensionDockTab {
  id: TabId;
  /** The `id` of its `dockTabs` registration. */
  registrationId: string;
  title: string;
  /** What `openDockTab` got as `params`, or an empty object. */
  params: JsonObject;
  /** Whether it is the selected tab of the dock. The dock can be closed all the same. */
  selected: boolean;
  /** The level of the dot of `notifyDockTab`, until the user sees the tab. */
  notification?: DockTabNotificationLevel;
}

export interface OpenDockTabOptions {
  /** The title of the tab, instead of the one of the registration. */
  title?: string;
  /**
   * What the tab is about, such as the name of a resource. Saved with the tab as JSON and passed to its `Content`.
   */
  params?: JsonObject;
}

export interface NotifyDockTabOptions {
  /**
   * How much it matters, which gives the dot its color.
   * @default "info"
   */
  level?: DockTabNotificationLevel;
}

export interface DockTabsOfExtension {
  open: (registration: Pick<DockTabRegistration, "id" | "title">, options?: OpenDockTabOptions) => TabId;
  get: () => ExtensionDockTab[];
  select: (tabId: TabId) => void;
  rename: (tabId: TabId, title: string) => void;
  notify: (tabId: TabId, options?: NotifyDockTabOptions) => void;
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
        open: (registration, { title, params = {} } = {}) =>
          getDockStore().createTab(
            {
              kind: TabKind.EXTENSION,
              title: title ?? getNumberedTitle(registration.title),
              extensionId,
              registrationId: registration.id,
              // A value JSON cannot hold would make the storage of the whole dock fail to save.
              params: JSON.parse(JSON.stringify(params)),
            },
            false,
          ).id,
        // The storage replaces all tabs on any change of the dock, such as each step of a resize. Compared by
        // structure, that does not reach the observers of the extension.
        get: () =>
          computed(
            () => {
              const { selectedTabId } = getDockStore();
              const notifiedTabs = di.inject(notifiedDockTabsInjectable);

              return ownTabs().map(({ id, registrationId, title, params }) => ({
                id,
                registrationId,
                title,
                params: toJS(params) ?? {},
                selected: id === selectedTabId,
                notification: notifiedTabs.getLevel(id),
              }));
            },
            { equals: compareStructural },
          ).get(),
        select: (tabId) =>
          forOwnTab(tabId, (dockStore) => {
            dockStore.selectTab(tabId);
            dockStore.open();
          }),
        rename: (tabId, title) => forOwnTab(tabId, (dockStore) => dockStore.renameTab(tabId, title)),
        notify: (tabId, { level = "info" } = {}) =>
          forOwnTab(tabId, () => di.inject(notifiedDockTabsInjectable).add(tabId, level)),
        close: (tabId) => forOwnTab(tabId, (dockStore) => dockStore.closeTab(tabId)),
      };
    };
  },
});

export default dockTabsOfExtensionInjectable;
