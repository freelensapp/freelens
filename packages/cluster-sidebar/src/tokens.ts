/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { StrictReactNode } from "@freelensapp/utilities";

import type { IComputedValue } from "mobx";

/**
 * The Kubernetes API resource that the page of a sidebar item lists, as its
 * route checks it: the plural name and the API group, `""` for the core group.
 */
export interface SidebarItemResource {
  apiName: string;
  group: string;
}

export interface SidebarItemRegistration {
  id?: undefined;
  parentId: string | null;
  title: StrictReactNode;
  onClick: () => void;
  getIcon?: () => StrictReactNode;
  isActive?: IComputedValue<boolean>;
  isVisible?: IComputedValue<boolean>;
  /**
   * Leaves a visible item out of the sidebar tree, and out of the tabs shown
   * for the pages of its parent. It stays a sidebar item for everything else
   * that reads them: the command palette lists it, and a favorite of it or of
   * its parent shows it. Defaults to `false`.
   */
  isHiddenInTree?: IComputedValue<boolean>;
  orderNumber: number | IComputedValue<number>;
  /**
   * The key of the saved order of the sidebar that gives a top-level item its
   * `orderNumber`, which a drag and drop moves. Defaults to the id of the item.
   * The top-level items of an extension share the key of the extension, so
   * that they move together.
   */
  orderKey?: string;
  /**
   * Orders the items that share an `orderKey` among themselves, such as the
   * top-level items of an extension, which the order of the extension places
   * as one block. It never moves an item out of its block. Items with the
   * same number, and items without one, keep the order of registration; an
   * item without one comes after the items with one.
   */
  orderNumberInBlock?: number;
  /**
   * The API resource that the page of the item lists, for an item whose page
   * lists one kind of resource. The command palette finds the item by the
   * names of the resource too, such as `deploy` or `deployments.apps`.
   */
  resource?: SidebarItemResource;
}

export interface SidebarItemDeclaration {
  id: string;
  parentId: string | null;
  title: StrictReactNode;
  onClick: () => void;
  getIcon?: () => StrictReactNode;
  isActive: IComputedValue<boolean>;
  isVisible: IComputedValue<boolean>;
  /**
   * Whether the item is left out of the sidebar tree; for an item with
   * children, whether none of its visible children is in the tree.
   */
  isHiddenInTree: IComputedValue<boolean>;
  /** The key of the saved order that places the item, when it is not its id. */
  orderKey?: string;
  /** The API resource that the page of the item lists, when it lists one kind of resource. */
  resource?: SidebarItemResource;
  children: SidebarItemDeclaration[];
}

/** Whether the sidebar tree shows the item: it is visible and not hidden in the tree. */
export const isShownInSidebarTree = (item: Pick<SidebarItemDeclaration, "isVisible" | "isHiddenInTree">) =>
  item.isVisible.get() && !item.isHiddenInTree.get();

export const sidebarItemInjectionToken = getInjectionToken<SidebarItemRegistration>({
  id: "sidebar-item-injection-token",
});
