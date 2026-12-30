/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./dock.scss";

import { ErrorBoundary } from "@freelensapp/error-boundary";
import { Icon } from "@freelensapp/icon";
import { ResizeDirection, ResizingAnchor } from "@freelensapp/resizing-anchor";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { MenuItem } from "../menu";
import { MenuActions } from "../menu/menu-actions";
import createResourceTabInjectable from "./create-resource/create-resource-tab.injectable";
import { CreateResource } from "./create-resource/view";
import { TabKind } from "./dock/store";
import dockStoreInjectable from "./dock/store.injectable";
import { DockTabs } from "./dock-tabs";
import { EditResource } from "./edit-resource/view";
import dockTabsOfExtensionInjectable from "./extension-tabs/dock-tabs-of-extension.injectable";
import extensionDockTabKindsInjectable from "./extension-tabs/extension-dock-tab-kinds.injectable";
import { ExtensionTab } from "./extension-tabs/view";
import { InstallChart } from "./install-chart/view";
import { LogsDockTab } from "./logs/view";
import createTerminalTabInjectable from "./terminal/create-terminal-tab.injectable";
import { TerminalWindow } from "./terminal/view";
import { UpgradeChart } from "./upgrade-chart/view";

import type { IComputedValue } from "mobx";

import type { DockStore, DockTab } from "./dock/store";
import type { DockTabsOfExtension } from "./extension-tabs/dock-tabs-of-extension.injectable";
import type { ExtensionDockTabKind } from "./extension-tabs/extension-dock-tab-kind-injection-token";

export interface DockProps {
  className?: string;
}

interface Dependencies {
  createResourceTab: () => void;
  createTerminalTab: () => void;
  dockStore: DockStore;
  extensionDockTabKinds: IComputedValue<ExtensionDockTabKind[]>;
  dockTabsOfExtension: (extensionId: string) => DockTabsOfExtension;
}

enum Direction {
  NEXT = 1,
  PREV = -1,
}

@observer
class NonInjectedDock extends React.Component<DockProps & Dependencies> {
  private readonly element = React.createRef<HTMLDivElement>();

  componentDidMount() {
    document.addEventListener("keydown", this.onKeyDown);
  }

  componentWillUnmount() {
    document.removeEventListener("keydown", this.onKeyDown);
  }

  onKeyDown = (evt: KeyboardEvent) => {
    const { close, selectedTab, requestCloseTab } = this.props.dockStore;
    const { code, ctrlKey, metaKey, shiftKey } = evt;

    // Determine if user working inside <Dock/> or using any other areas in app
    const dockIsFocused = this.element.current?.contains(document.activeElement);

    if (!selectedTab || !dockIsFocused) return;

    if (shiftKey && code === "Escape") {
      close();
    }

    if ((ctrlKey && code === "KeyW") || (metaKey && code === "KeyW")) {
      requestCloseTab(selectedTab.id);
      this.element.current?.focus(); // Avoid loosing focus when closing tab
    }

    if (ctrlKey && code === "Period") {
      this.switchToNextTab(selectedTab, Direction.NEXT);
    }

    if (ctrlKey && code === "Comma") {
      this.switchToNextTab(selectedTab, Direction.PREV);
    }
  };

  onChangeTab = (tab: DockTab) => {
    const { open, selectTab } = this.props.dockStore;

    open();
    selectTab(tab.id);
    this.element.current?.focus();
  };

  switchToNextTab = (selectedTab: DockTab, direction: Direction) => {
    const { tabs } = this.props.dockStore;
    const currentIndex = tabs.indexOf(selectedTab);
    const nextIndex = currentIndex + direction;

    // check if moving to the next or previous tab is possible.
    if (nextIndex >= tabs.length || nextIndex < 0) return;

    const nextElement = tabs[nextIndex];

    this.onChangeTab(nextElement);
  };

  renderTab(tab: DockTab) {
    switch (tab.kind) {
      // These dock views resolve their props asynchronously (async
      // withInjectables). Key them by tab id so switching tabs remounts the
      // view instead of feeding new props to a mounted instance — otherwise the
      // view would keep the previously-selected tab's resolved state instead of
      // showing its loading placeholder while re-resolving.
      case TabKind.CREATE_RESOURCE:
        return <CreateResource key={tab.id} tabId={tab.id} />;
      case TabKind.EDIT_RESOURCE:
        return <EditResource key={tab.id} tabId={tab.id} />;
      case TabKind.INSTALL_CHART:
        return <InstallChart key={tab.id} tabId={tab.id} />;
      case TabKind.UPGRADE_CHART:
        return <UpgradeChart key={tab.id} tab={tab} />;
      // The log list wires its reactions to the model of its tab when it
      // mounts: fed the model of another tab, it would keep following the
      // first one, and never scroll the new tab to its last lines.
      case TabKind.POD_LOGS:
        return <LogsDockTab key={tab.id} tab={tab} />;
      case TabKind.TERMINAL:
        return <TerminalWindow tab={tab} />;
      case TabKind.EXTENSION:
        return <ExtensionTab key={tab.id} tab={tab} />;
    }
  }

  renderTabContent() {
    const { isOpen, height, selectedTab } = this.props.dockStore;

    if (!isOpen || !selectedTab) return null;

    return (
      <div
        className={`tab-content ${selectedTab.kind}`}
        style={{ flexBasis: height }}
        data-testid={`dock-tab-content-for-${selectedTab.id}`}
      >
        {this.renderTab(selectedTab)}
      </div>
    );
  }

  render() {
    const { className, dockStore } = this.props;
    const { isOpen, toggle, tabs, toggleFillSize, selectedTab, hasTabs, fullSize } = this.props.dockStore;

    return (
      <div className={cssNames("Dock", className, { isOpen, fullSize })} ref={this.element} tabIndex={-1}>
        <ResizingAnchor
          disabled={!hasTabs()}
          getCurrentExtent={() => dockStore.height}
          minExtent={dockStore.minHeight}
          maxExtent={dockStore.maxHeight}
          direction={ResizeDirection.VERTICAL}
          onStart={dockStore.open}
          onMinExtentSucceed={dockStore.close}
          onMinExtentExceed={dockStore.open}
          onDrag={(extent) => (dockStore.height = extent)}
        />
        <div className="tabs-container flex items-center">
          <DockTabs tabs={tabs} selectedTab={selectedTab} autoFocus={isOpen} onChangeTab={this.onChangeTab} />
          <div
            className={cssNames("toolbar flex gap-2 items-center grow shrink-0 basis-0", { "pl-0": tabs.length == 0 })}
          >
            <div className="dock-menu grow shrink-0 basis-0">
              <MenuActions
                id="menu-actions-for-dock"
                usePortal
                triggerIcon={{ material: "add", className: "new-dock-tab", tooltip: "New tab" }}
                closeOnScroll={false}
              >
                <MenuItem className="create-terminal-tab" onClick={() => this.props.createTerminalTab()}>
                  <Icon small material="terminal" />
                  Terminal session
                </MenuItem>
                <MenuItem className="create-resource-tab" onClick={() => this.props.createResourceTab()}>
                  <Icon small material="create" />
                  Create resource
                </MenuItem>
                {this.props.extensionDockTabKinds.get().map((kind) => {
                  const { extensionId, id, menuItem, components } = kind;

                  return (
                    menuItem && (
                      <MenuItem
                        key={`${extensionId}-${id}`}
                        onClick={() => this.props.dockTabsOfExtension(extensionId).open(kind)}
                      >
                        {components.Icon && <components.Icon />}
                        {menuItem.title}
                      </MenuItem>
                    )
                  );
                })}
              </MenuActions>
            </div>
            {hasTabs() && (
              <>
                <Icon
                  material={fullSize ? "fullscreen_exit" : "fullscreen"}
                  tooltip={fullSize ? "Exit full size mode" : "Fit to window"}
                  onClick={toggleFillSize}
                />
                <Icon
                  material={`keyboard_arrow_${isOpen ? "down" : "up"}`}
                  tooltip={isOpen ? "Minimize" : "Open"}
                  onClick={toggle}
                />
              </>
            )}
          </div>
        </div>
        <ErrorBoundary>{this.renderTabContent()}</ErrorBoundary>
      </div>
    );
  }
}

export const Dock = withInjectables<Dependencies, DockProps>(
  NonInjectedDock,

  {
    getProps: (di, props) => ({
      createResourceTab: di.inject(createResourceTabInjectable),
      dockStore: di.inject(dockStoreInjectable),
      createTerminalTab: di.inject(createTerminalTabInjectable),
      extensionDockTabKinds: di.inject(extensionDockTabKindsInjectable),
      dockTabsOfExtension: di.inject(dockTabsOfExtensionInjectable),
      ...props,
    }),
  },
);
