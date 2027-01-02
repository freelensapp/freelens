/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { ConfirmDialog } from "./confirm-dialog";
import openConfirmDialogInjectable from "./open.injectable";
import confirmDialogStateInjectable from "./state.injectable";

import type { ShowNotification } from "@freelensapp/notifications";

import type { RenderResult } from "@testing-library/react";
import type { IObservableValue } from "mobx";
import type { ReactElement } from "react";
import type { Mock } from "vitest";

import type { ConfirmDialogParams } from "./confirm-dialog";
import type { OpenConfirmDialog } from "./open.injectable";

describe("<ConfirmDialog />", () => {
  let rendered: RenderResult;
  let open: OpenConfirmDialog;
  let state: IObservableValue<ConfirmDialogParams | undefined>;
  let showErrorNotification: Mock<ShowNotification>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    showErrorNotification = vi.fn<ShowNotification>(() => () => {});
    di.override(showErrorNotificationInjectable, () => showErrorNotification);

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

  describe.each(["Ok", "Cancel"])("when the action of %s fails", (button) => {
    const failWith = async (error: unknown) => {
      const fail = () => Promise.reject(error);

      act(() => open({ message: "First?", ok: fail, cancel: fail }));
      await act(async () => fireEvent.click(rendered.getByText(button)));
    };

    it("shows the message of the Kubernetes API", async () => {
      const message = 'admission webhook "deny.example.com" denied the request: the namespace is protected';

      await failWith(new JsonApiErrorParsed({ code: 400, message }, [message], 400));

      expect(showErrorNotification).toHaveBeenCalledTimes(1);
      const { container } = render(showErrorNotification.mock.calls[0][0] as ReactElement);

      expect(container).toHaveTextContent(message);
      expect(state.get()).toBeUndefined();
    });

    it("does not repeat an error the API has already notified of", async () => {
      const error = new JsonApiErrorParsed({ code: 403, message: "Forbidden" }, ["Forbidden"], 403);

      error.isUsedForNotification = true;
      await failWith(error);

      expect(showErrorNotification).not.toHaveBeenCalled();
      expect(state.get()).toBeUndefined();
    });
  });
});
