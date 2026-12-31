/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { JsonObject } from "@freelensapp/type-fest";

import type { IComputedValue } from "mobx";
import type React from "react";

import type { TabId } from "../dock/store";

export interface DockTabContentProps {
  /**
   * The id of the tab, which stays the same after a restart. An extension keeps the state of the tab under it.
   */
  tabId: TabId;

  /**
   * What `openDockTab` got as `params`, or an empty object. They are saved with the tab, so after an update of the
   * extension they may be the ones an earlier version of it wrote.
   */
  params: JsonObject;
}

export interface DockTabIconProps {
  /**
   * The id of the tab; none in the "New tab" menu.
   */
  tabId?: TabId;
}

export interface DockTabComponents {
  /**
   * What the tab shows. Only the selected tab of an open dock is mounted, so whatever has to outlive a switch to
   * another tab is kept outside the component.
   */
  Content: React.ComponentType<DockTabContentProps>;

  /**
   * The icon of the tab and of its item in the "New tab" menu. It is mounted for every tab, selected or not, so it can
   * show the state of the tab, such as work in progress.
   */
  Icon?: React.ComponentType<DockTabIconProps>;
}

/**
 * A `dockTabs` registration: a kind of tab that the extension adds to the dock of the cluster view, next to the
 * terminals, the resource editors and the logs. `openDockTab` of the extension opens a tab of the kind.
 */
export interface DockTabRegistration {
  /**
   * The id of the kind, unique within the extension. The open tabs are saved with it.
   */
  id: string;

  /**
   * The title of a tab that is opened without one. The second and further ones get a number.
   */
  title: string;

  components: DockTabComponents;

  /**
   * Whether the kind is available, `true` by default. While it is `false`, the menu has no item for it, `openDockTab`
   * throws, and its open tabs stay with a note in place of their content.
   */
  enabled?: IComputedValue<boolean>;

  /**
   * Adds an item with this title to the "New tab" menu of the dock, which opens a tab of the kind.
   */
  menuItem?: { title: string };

  /**
   * Asked before the user closes the tab, alone or with others. The tab stays when it returns `false`.
   * `closeDockTab` does not ask.
   */
  canClose?: (tabId: TabId) => boolean | Promise<boolean>;

  /**
   * Called after the tab is closed, whoever closed it, to drop the state kept for it. It is not called for a tab that
   * is closed while the extension or the kind is disabled: `getDockTabs` tells on activation which tabs are left.
   */
  onClose?: (tabId: TabId) => void | Promise<void>;
}
