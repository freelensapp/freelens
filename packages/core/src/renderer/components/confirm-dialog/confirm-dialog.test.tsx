/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { ConfirmDialog } from "./confirm-dialog";
import openConfirmDialogInjectable from "./open.injectable";
import confirmDialogStateInjectable from "./state.injectable";

import type { RenderResult } from "@testing-library/react";
import type { IObservableValue } from "mobx";

import type { ConfirmDialogParams } from "./confirm-dialog";
import type { OpenConfirmDialog } from "./open.injectable";

describe("<ConfirmDialog />", () => {
  let rendered: RenderResult;
  let open: OpenConfirmDialog;
  let state: IObservableValue<ConfirmDialogParams | undefined>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    open = di.inject(openConfirmDialogInjectable);
    state = di.inject(confirmDialogStateInjectable);
    rendered = renderFor(di)(<ConfirmDialog />);
  });

  it.each(["Ok", "Cancel"])("closes after the action of %s", async (button) => {
    act(() => open({ message: "First?" }));
    await act(async () => fireEvent.click(rendered.getByText(button)));

    expect(state.get()).toBeUndefined();
  });

  it.each(["Ok", "Cancel"])("keeps a question that is opened during the action of %s", async (button) => {
    const action = Promise.withResolvers<void>();

    act(() => open({ message: "First?", ok: () => action.promise, cancel: () => action.promise }));
    await act(async () => fireEvent.click(rendered.getByText(button)));
    act(() => open({ message: "Second?" }));
    await act(async () => action.resolve());

    expect(rendered.getByText("Second?")).toBeInTheDocument();
    expect(state.get()?.message).toBe("Second?");
  });

  it("keeps a question that is opened right after another one is closed", async () => {
    act(() => open({ message: "First?" }));
    // The Dialog closes itself once more when its isOpen becomes false.
    act(() => state.set(undefined));
    act(() => open({ message: "Second?" }));
    await act(async () => {});

    expect(rendered.getByText("Second?")).toBeInTheDocument();
    // With this class it would be transparent, and block the window all the same.
    expect(rendered.getByTestId("confirmation-dialog")).not.toHaveClass("leave");
    expect(state.get()?.message).toBe("Second?");
  });
});
