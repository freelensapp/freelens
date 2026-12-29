/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import clearCreateResourceTabDataInjectable from "../create-resource/clear-create-resource-tab-data.injectable";
import clearEditResourceTabDataInjectable from "../edit-resource/clear-edit-resource-tab-data.injectable";
import findExtensionDockTabKindInjectable from "../extension-tabs/find-extension-dock-tab-kind.injectable";
import clearInstallChartTabDataInjectable from "../install-chart/clear-install-chart-tab-data.injectable";
import clearLogTabDataInjectable from "../logs/clear-log-tab-data.injectable";
import isLogsTabDataValidInjectable from "../logs/is-logs-tab-data-valid.injectable";
import clearTerminalTabDataInjectable from "../terminal/clear-terminal-tab-data.injectable";
import clearUpgradeChartTabDataInjectable from "../upgrade-chart/clear-upgrade-chart-tab-data.injectable";
import dockStorageInjectable from "./dock-storage.injectable";
import { DockStore, TabKind } from "./store";

const dockStoreInjectable = getInjectable({
  id: "dock-store",

  instantiate: (di) => {
    const findExtensionDockTabKind = di.inject(findExtensionDockTabKindInjectable);
    const logger = di.inject(loggerInjectionToken);

    return new DockStore({
      storage: di.inject(dockStorageInjectable),
      tabDataClearers: {
        [TabKind.POD_LOGS]: di.inject(clearLogTabDataInjectable),
        [TabKind.UPGRADE_CHART]: di.inject(clearUpgradeChartTabDataInjectable),
        [TabKind.CREATE_RESOURCE]: di.inject(clearCreateResourceTabDataInjectable),
        [TabKind.EDIT_RESOURCE]: di.inject(clearEditResourceTabDataInjectable),
        [TabKind.INSTALL_CHART]: di.inject(clearInstallChartTabDataInjectable),
        [TabKind.TERMINAL]: di.inject(clearTerminalTabDataInjectable),
        [TabKind.EXTENSION]: (tabId, tab) => {
          const kind = findExtensionDockTabKind(tab);

          // Async, so that a promise an async onClose rejects is logged as an error it throws is.
          void (async () => kind?.onClose?.(tabId))().catch((error) => {
            logger.error(`[EXTENSIONS]: ${kind?.extensionName}: onClose of a dock tab threw`, error);
          });
        },
      },
      tabDataValidator: {
        [TabKind.POD_LOGS]: di.inject(isLogsTabDataValidInjectable),
      },
      getCloseGuard: (tab) => {
        const kind = findExtensionDockTabKind(tab);
        const canClose = kind?.canClose;

        if (!canClose) return undefined;

        // A question that fails must not leave a tab that cannot be closed.
        return async () => {
          try {
            return await canClose(tab.id);
          } catch (error) {
            logger.error(`[EXTENSIONS]: ${kind.extensionName}: canClose of a dock tab threw, the tab is closed`, error);

            return true;
          }
        };
      },
    });
  },
});

export default dockStoreInjectable;
