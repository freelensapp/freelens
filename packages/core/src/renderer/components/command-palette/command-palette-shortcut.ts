/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The keyboard shortcut that opens the command palette, in the notation of `onKeyboardShortcut`,
 * which is also how it is shown to the user.
 */
export const getCommandPaletteShortcut = (isMac: boolean) => (isMac ? "Shift+Cmd+P" : "Shift+Ctrl+P");

/**
 * The same shortcut in the notation of `aria-keyshortcuts`, which names the modifiers `Meta` and
 * `Control`.
 */
export const getCommandPaletteAriaKeyShortcuts = (isMac: boolean) =>
  getCommandPaletteShortcut(isMac).replace("Cmd", "Meta").replace("Ctrl", "Control");
