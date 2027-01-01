/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { useEffect } from "react";
import invokeShortcutInjectable, { InvokeShortcut } from "./invoke-shortcut.injectable";

import type { StrictReactNode } from "@freelensapp/utilities";

export interface KeyboardShortcutListenerProps {
  children: StrictReactNode;
}

interface Dependencies {
  invokeShortcut: InvokeShortcut;
}

const NonInjectedKeyboardShortcutListener = ({
  children,
  invokeShortcut,
}: KeyboardShortcutListenerProps & Dependencies) => {
  useEffect(() => {
    document.addEventListener("keydown", invokeShortcut);

    return () => {
      document.removeEventListener("keydown", invokeShortcut);
    };
  });

  return <>{children}</>;
};

export const KeyboardShortcutListener = withInjectables<Dependencies, KeyboardShortcutListenerProps>(
  NonInjectedKeyboardShortcutListener,

  {
    getProps: (di, props) => ({
      invokeShortcut: di.inject(invokeShortcutInjectable),
      ...props,
    }),
  },
);
