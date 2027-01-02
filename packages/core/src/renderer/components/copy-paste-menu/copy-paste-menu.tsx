/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { withInjectables } from "@ogre-tools/injectable-react";
import { runInAction } from "mobx";
import { observer } from "mobx-react";
import { useEffect, useRef } from "react";
import { Menu, MenuItem } from "../menu";
import copyPasteMenuStateInjectable from "./state.injectable";

import type { Logger } from "@freelensapp/logger";

import type { IObservableValue } from "mobx";

export interface CopyPasteMenuParams {
  position: { x: number; y: number };

  /**
   * The selected text, as it was when the menu was opened. "Copy" is disabled when it is empty.
   */
  selection: string;

  /**
   * Shows "Paste" when given.
   */
  paste?: () => void;
}

interface Dependencies {
  state: IObservableValue<CopyPasteMenuParams | undefined>;
  logger: Logger;
}

const NonInjectedCopyPasteMenu = observer(({ state, logger }: Dependencies) => {
  const params = state.get();
  const lastParams = useRef(params);
  const focusedBefore = useRef<HTMLElement | null>(null);

  // The menu fades out with the items it was opened with.
  lastParams.current = params ?? lastParams.current;
  const { position, selection, paste } = lastParams.current ?? {};

  useEffect(() => {
    if (params && document.activeElement instanceof HTMLElement) {
      // The keys pressed in the menu are not for the terminal below it.
      focusedBefore.current = document.activeElement;
      focusedBefore.current.blur();
    }
  }, [params]);

  const close = () => {
    const { activeElement } = document;

    runInAction(() => state.set(undefined));

    // A click elsewhere has moved the focus already.
    if (!activeElement || activeElement === document.body || activeElement.closest(".CopyPasteMenu")) {
      focusedBefore.current?.focus();
    }
  };

  const copy = () => {
    navigator.clipboard.writeText(selection ?? "").catch((error) => {
      logger.warn("[COPY-PASTE-MENU]: failed to write the clipboard", error);
    });
  };

  return (
    <Menu
      usePortal
      className="CopyPasteMenu"
      isOpen={Boolean(params)}
      open={() => {}}
      close={close}
      cursorPosition={position}
      data-testid="copy-paste-menu"
    >
      <MenuItem onClick={copy} disabled={!selection}>
        Copy
      </MenuItem>
      {paste && <MenuItem onClick={paste}>Paste</MenuItem>}
    </Menu>
  );
});

export const CopyPasteMenu = withInjectables<Dependencies>(NonInjectedCopyPasteMenu, {
  getProps: (di, props) => ({
    ...props,
    state: di.inject(copyPasteMenuStateInjectable),
    logger: di.inject(loggerInjectionToken),
  }),
});
