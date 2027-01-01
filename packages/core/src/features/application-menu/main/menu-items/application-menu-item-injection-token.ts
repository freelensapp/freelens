/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { SetOptional } from "@freelensapp/type-fest";
import type { Orderable } from "@freelensapp/utilities";

import type {
  BaseWindow,
  BrowserWindow,
  MenuItem as ElectronMenuItem,
  KeyboardEvent,
  MenuItemConstructorOptions,
} from "electron";
import type { IComputedValue } from "mobx";

import type { Discriminable } from "../../../../common/utils/composable-responsibilities/discriminable/discriminable";
import type { MaybeShowable } from "../../../../common/utils/composable-responsibilities/showable/showable";
import type { ChildOfParentComposite, ParentOfChildComposite } from "../../../../common/utils/composite/interfaces";

export interface MayHaveKeyboardShortcut {
  keyboardShortcut?: string;
}

export interface MayBeHiddenFromMenu {
  // Note: a menu item which is hidden is still part of the menu, so its keyboard
  // shortcut keeps working. This allows registering alternative shortcuts for an
  // action without showing duplicate items in the menu.
  visible?: boolean;
}

export interface MayBeDisabled {
  // A disabled menu item is greyed out, and its keyboard shortcut does nothing.
  isEnabled?: IComputedValue<boolean>;
}

export interface ElectronClickable {
  // TODO: This leaky abstraction is exposed in Extension API, therefore cannot be updated
  onClick: (
    menuItem: ElectronMenuItem,
    browserWindow: (BrowserWindow | BaseWindow) | undefined,
    event: KeyboardEvent,
  ) => void;
}

export interface Labeled {
  label: string;
}

export interface MaybeLabeled extends SetOptional<Labeled, "label"> {}

type ApplicationMenuItemType<T extends string> =
  // Note: "kind" is being used for Discriminated unions of TypeScript to achieve type narrowing.
  // See: https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions
  Discriminable<T> & ParentOfChildComposite & ChildOfParentComposite & MaybeShowable & Orderable;

export type TopLevelMenu = ApplicationMenuItemType<"top-level-menu"> & { parentId: "root" } & Labeled &
  MayHaveElectronRole;

interface MayHaveElectronRole {
  role?: ElectronRoles;
}

type ElectronRoles = Exclude<MenuItemConstructorOptions["role"], undefined>;

export type SubMenu = ApplicationMenuItemType<"sub-menu"> & Labeled & ChildOfParentComposite;

export type ClickableMenuItem = ApplicationMenuItemType<"clickable-menu-item"> &
  MenuItem &
  Labeled &
  ElectronClickable &
  MayBeDisabled;

export type OsActionMenuItem = ApplicationMenuItemType<"os-action-menu-item"> &
  MenuItem &
  MaybeLabeled &
  TriggersElectronAction;

type MenuItem = ChildOfParentComposite & MayHaveKeyboardShortcut & MayBeHiddenFromMenu;

interface TriggersElectronAction {
  actionName: ElectronRoles;
}

// Todo: SeparatorMenuItem
export type Separator = ApplicationMenuItemType<"separator"> & ChildOfParentComposite;

export type ApplicationMenuItemTypes = TopLevelMenu | SubMenu | OsActionMenuItem | ClickableMenuItem | Separator;

const applicationMenuItemInjectionToken = getInjectionToken<ApplicationMenuItemTypes>({
  id: "application-menu-item-injection-token",
});

export default applicationMenuItemInjectionToken;
