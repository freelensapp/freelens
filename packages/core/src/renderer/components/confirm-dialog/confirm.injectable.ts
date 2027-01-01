/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { when } from "mobx";
import openConfirmDialogInjectable from "./open.injectable";
import confirmDialogStateInjectable from "./state.injectable";

import type { ConfirmDialogBooleanParams } from "./confirm-dialog";

export type Confirm = (params: ConfirmDialogBooleanParams) => Promise<boolean>;

const confirmInjectable = getInjectable({
  id: "confirm",
  instantiate: (di): Confirm => {
    const open = di.inject(openConfirmDialogInjectable);
    const state = di.inject(confirmDialogStateInjectable);

    return (params) =>
      new Promise((resolve) => {
        open({
          ok: () => resolve(true),
          cancel: () => resolve(false),
          ...params,
        });

        // There is one dialog: another question that takes it over leaves this one without its buttons, so it
        // counts as declined. After an answer this resolves nothing.
        const shown = state.get();

        when(
          () => state.get() !== shown,
          () => resolve(false),
        );
      });
  },
});

export default confirmInjectable;
