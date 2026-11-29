/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */
/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useEffect } from "react";
import { extensionsTabs } from "../../../common/front-end-routing/routes/extensions/extensions-route.injectable";
import navigateToExtensionsInjectable from "../../../common/front-end-routing/routes/extensions/navigate-to-extensions.injectable";
import { Gutter } from "../gutter";
import { DropFileInput } from "../input";
import { SettingLayout } from "../layout/setting-layout";
import styles from "./extensions.module.scss";
import extensionsTabOfRouteInjectable from "./extensions-tab-of-route.injectable";
import { ExtensionInstall } from "./install";
import installOnDropInjectable from "./install-on-drop.injectable";
import { InstalledExtensions } from "./installed-extensions";
import { MarketplaceExtensions } from "./marketplace-extensions/marketplace-extensions";
import { Notice } from "./notice";

import type { IComputedValue } from "mobx";

import type { ExtensionsTab } from "../../../common/front-end-routing/routes/extensions/extensions-route.injectable";
import type { NavigateToExtensions } from "../../../common/front-end-routing/routes/extensions/navigate-to-extensions.injectable";
import type { InstallOnDrop } from "./install-on-drop.injectable";

const ExtensionsNotice = () => (
  <Notice className={styles.notice}>
    <p>{"Add new features via Freelens Extensions."}</p>
  </Notice>
);

interface ExtensionTabsProps {
  activeTab: ExtensionsTab;
  onTabChange: (tab: ExtensionsTab) => void;
}

const extensionsTabTitles: Record<ExtensionsTab, string> = {
  installed: "Installed",
  marketplace: "Marketplace",
};

const ExtensionTabs = ({ activeTab, onTabChange }: ExtensionTabsProps) => (
  <div className={styles.tabs} role="tablist">
    {extensionsTabs.map((tab) => (
      <button
        key={tab}
        role="tab"
        aria-selected={activeTab === tab}
        onClick={() => onTabChange(tab)}
        className={`${styles.tabButton} ${activeTab === tab ? styles.tabActive : styles.tabInactive}`}
      >
        {extensionsTabTitles[tab]}
      </button>
    ))}
  </div>
);

interface Dependencies {
  installOnDrop: InstallOnDrop;
  tabOfRoute: IComputedValue<ExtensionsTab | undefined>;
  navigateToExtensions: NavigateToExtensions;
}

const extensionsActiveTabStorageKey = "extensions-active-tab";

const readStoredActiveTab = (): ExtensionsTab => {
  const stored = localStorage.getItem(extensionsActiveTabStorageKey);

  return stored === "marketplace" ? "marketplace" : "installed";
};

const NonInjectedExtensions = observer(({ installOnDrop, tabOfRoute, navigateToExtensions }: Dependencies) => {
  const routeTab = tabOfRoute.get();
  const activeTab = routeTab ?? readStoredActiveTab();

  // A link to a tab is remembered like a click on it, so that `/extensions`
  // alone opens the page where it was left.
  useEffect(() => {
    if (routeTab) {
      localStorage.setItem(extensionsActiveTabStorageKey, routeTab);
    }
  }, [routeTab]);

  const changeTab = (tab: ExtensionsTab) => navigateToExtensions(tab, { withoutAffectingBackButton: true });

  return (
    <DropFileInput onDropFiles={installOnDrop}>
      <SettingLayout className="Extensions" contentGaps={false} data-testid="extensions-page">
        <section>
          <h1>Extensions</h1>
          <ExtensionsNotice />
          <ExtensionInstall />
          <Gutter size="md" />

          <ExtensionTabs activeTab={activeTab} onTabChange={changeTab} />
          {activeTab === "installed" ? <InstalledExtensions /> : <MarketplaceExtensions />}
        </section>
      </SettingLayout>
    </DropFileInput>
  );
});

export const Extensions = withInjectables<Dependencies>(NonInjectedExtensions, {
  getProps: (di) => ({
    installOnDrop: di.inject(installOnDropInjectable),
    tabOfRoute: di.inject(extensionsTabOfRouteInjectable),
    navigateToExtensions: di.inject(navigateToExtensionsInjectable),
  }),
});
