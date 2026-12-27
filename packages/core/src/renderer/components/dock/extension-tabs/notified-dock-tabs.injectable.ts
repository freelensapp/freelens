/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { action, computed, observable, reaction } from "mobx";
import activeKubernetesClusterInjectable from "../../../cluster-frame-context/active-kubernetes-cluster.injectable";
import dockStoreInjectable from "../dock/store.injectable";

import type { TabId } from "../dock/store";

export interface NotifiedDockTabs {
  has: (tabId: TabId) => boolean;
  add: (tabId: TabId) => void;
}

/**
 * The tabs with something new in them that the user has not seen yet. Not saved: after a restart there are none.
 */
const notifiedDockTabsInjectable = getInjectable({
  id: "notified-dock-tabs",

  instantiate: (di): NotifiedDockTabs => {
    const dockStore = di.inject(dockStoreInjectable);
    const activeCluster = di.inject(activeKubernetesClusterInjectable);
    const notified = observable.set<TabId>();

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
      has: (tabId) => notified.has(tabId),
      add: action((tabId) => {
        if (tabId !== shownTabId.get()) notified.add(tabId);
      }),
    };
  },
});

export default notifiedDockTabsInjectable;
