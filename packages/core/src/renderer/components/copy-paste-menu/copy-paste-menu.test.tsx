/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { CopyPasteMenu } from "./copy-paste-menu";
import openCopyPasteMenuInjectable from "./open.injectable";
import copyPasteMenuStateInjectable from "./state.injectable";

import type { RenderResult } from "@testing-library/react";
import type { IObservableValue } from "mobx";

import type { CopyPasteMenuParams } from "./copy-paste-menu";
import type { OpenCopyPasteMenu } from "./open.injectable";

describe("<CopyPasteMenu />", () => {
  const position = { x: 10, y: 20 };
  const writeText = vi.fn(async () => {});
  let rendered: RenderResult;
  let open: OpenCopyPasteMenu;
  let state: IObservableValue<CopyPasteMenuParams | undefined>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    writeText.mockClear();
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    open = di.inject(openCopyPasteMenuInjectable);
    state = di.inject(copyPasteMenuStateInjectable);
    rendered = renderFor(di)(
      <>
        <input data-testid="terminal" />
        <input data-testid="elsewhere" />
        <CopyPasteMenu />
      </>,
    );
    rendered.getByTestId("terminal").focus();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("copies the selection and gives the focus back", () => {
    act(() => open({ position, selection: "some text", paste: () => {} }));
    expect(rendered.getByTestId("terminal")).not.toHaveFocus();

    fireEvent.click(rendered.getByText("Copy"));

    expect(writeText).toHaveBeenCalledWith("some text");
    expect(state.get()).toBeUndefined();
    expect(rendered.getByTestId("terminal")).toHaveFocus();
  });

  it("disables Copy without a selection", () => {
    act(() => open({ position, selection: "", paste: () => {} }));

    expect(rendered.getByText("Copy")).toHaveClass("disabled");
  });

  it("pastes", () => {
    const paste = vi.fn();

    act(() => open({ position, selection: "", paste }));
    fireEvent.click(rendered.getByText("Paste"));

    expect(paste).toHaveBeenCalledTimes(1);
    expect(state.get()).toBeUndefined();
  });

  it("has no Paste where there is nothing to paste into", () => {
    act(() => open({ position, selection: "some text" }));

    expect(rendered.queryByText("Paste")).not.toBeInTheDocument();
  });

  it("leaves the focus where a click outside has moved it", () => {
    act(() => open({ position, selection: "some text" }));
    rendered.getByTestId("elsewhere").focus();
    fireEvent.click(rendered.getByTestId("elsewhere"));

    expect(state.get()).toBeUndefined();
    expect(rendered.getByTestId("elsewhere")).toHaveFocus();
  });
});
