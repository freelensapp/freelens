/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { withInjectables } from "@ogre-tools/injectable-react";
import isMacInjectable from "../../../common/vars/is-mac.injectable";
import { CommandDialog } from "../command-palette/command-dialog";
import commandOverlayInjectable from "../command-palette/command-overlay.injectable";
import {
  getCommandPaletteAriaKeyShortcuts,
  getCommandPaletteShortcut,
} from "../command-palette/command-palette-shortcut";
import styles from "./sidebar-search.module.scss";

import type { CommandOverlay } from "../command-palette/command-overlay.injectable";

interface Dependencies {
  commandOverlay: CommandOverlay;
  isMac: boolean;
}

const NonInjectedSidebarSearch = ({ commandOverlay, isMac }: Dependencies) => (
  <button
    type="button"
    className={styles.sidebarSearch}
    onClick={() => commandOverlay.open(<CommandDialog />)}
    // The icon renders its name as text, so the label keeps it out of the accessible name.
    aria-label="Search"
    aria-keyshortcuts={getCommandPaletteAriaKeyShortcuts(isMac)}
    title="Open the command palette"
    data-testid="sidebar-search"
  >
    <Icon material="search" small />
    <span className={styles.label}>Search</span>
    <kbd className={styles.shortcut}>{getCommandPaletteShortcut(isMac)}</kbd>
  </button>
);

export const SidebarSearch = withInjectables<Dependencies>(NonInjectedSidebarSearch, {
  getProps: (di, props) => ({
    ...props,
    commandOverlay: di.inject(commandOverlayInjectable),
    isMac: di.inject(isMacInjectable),
  }),
});
