/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { action, computed, observable, reaction } from "mobx";
import activeKubernetesClusterInjectable from "../../../cluster-frame-context/active-kubernetes-cluster.injectable";
import dockStoreInjectable from "../dock/store.injectable";

import type { TabId } from "../dock/store";

/** From the weakest to the strongest. */
const levels = ["info", "warning", "error"] as const;

/**
 * How much a notification of a dock tab matters: something new, something to look into, or something that failed or
 * waits for the user.
 */
export type DockTabNotificationLevel = (typeof levels)[number];

export interface NotifiedDockTabs {
  getLevel: (tabId: TabId) => DockTabNotificationLevel | undefined;
  add: (tabId: TabId, level: DockTabNotificationLevel) => void;
}

/**
 * The tabs with something new in them that the user has not seen yet. Not saved: after a restart there are none.
 */
const notifiedDockTabsInjectable = getInjectable({
  id: "notified-dock-tabs",

  instantiate: (di): NotifiedDockTabs => {
    const dockStore = di.inject(dockStoreInjectable);
    const activeCluster = di.inject(activeKubernetesClusterInjectable);
    const notified = observable.map<TabId, DockTabNotificationLevel>();

    // The frame stays, with its dock, while the user looks at another cluster.
    const shownTabId = computed(() =>
      dockStore.isOpen && activeCluster.get()?.status.active !== false ? dockStore.selectedTabId : undefined,
    );

    reaction(
      () => shownTabId.get(),
      (tabId) => {
        if (tabId) notified.delete(tabId);
      },
    );
    dockStore.onTabClose(({ tabId }) => notified.delete(tabId));

    return {
      getLevel: (tabId) => notified.get(tabId),
      add: action((tabId, level) => {
        const current = notified.get(tabId);
        const isStronger = !current || levels.indexOf(level) > levels.indexOf(current);

        if (tabId !== shownTabId.get() && isStronger) notified.set(tabId, level);
      }),
    };
  },
});

export default notifiedDockTabsInjectable;
