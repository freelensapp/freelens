/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import openConfirmDialogInjectable from "../../confirm-dialog/open.injectable";
import createTerminalTabInjectable from "../../dock/terminal/create-terminal-tab.injectable";
import sendCommandInjectable from "../../dock/terminal/send-command.injectable";
import hideDetailsInjectable from "../../kube-detail-params/hide-details.injectable";
import nodeStoreInjectable from "../../nodes/store.injectable";
import { type DiRender, renderFor } from "../../test-utils/renderFor";
import { NodeMenu } from "../node-menu";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type { NodeStore } from "../../nodes/store";

vi.mock("../../menu", () => ({
  __esModule: true,
  MenuItem: ({ onClick, children }: { onClick: () => void; children?: React.ReactNode }) => (
    <div data-testid="menu-item-testid" onClick={onClick}>
      {children}
    </div>
  ),
}));

describe("pod-node-menu", () => {
  let di: DiContainer;
  let render: DiRender;
  let createTerminalTabMock: Mock;
  let openConfirmDialogMock: Mock;
  let sendCommandMock: Mock;
  let hideDetailsMock: Mock;
  let patchNodeMock: Mock;
  let showErrorNotificationMock: Mock;

  beforeEach(() => {
    di = getDiForUnitTesting();

    createTerminalTabMock = vi.fn();
    openConfirmDialogMock = vi.fn((params) => params.ok());
    sendCommandMock = vi.fn(() => Promise.resolve());
    hideDetailsMock = vi.fn();
    patchNodeMock = vi.fn(async (node) => node);
    showErrorNotificationMock = vi.fn();

    di.override(createTerminalTabInjectable, () => createTerminalTabMock);
    di.override(openConfirmDialogInjectable, () => openConfirmDialogMock);
    di.override(sendCommandInjectable, () => sendCommandMock);
    di.override(hideDetailsInjectable, () => hideDetailsMock);
    di.override(nodeStoreInjectable, () => ({ patch: patchNodeMock }) as unknown as NodeStore);
    di.override(showErrorNotificationInjectable, () => showErrorNotificationMock);

    render = renderFor(di);
  });

  it("given null object should render null component", () => {
    // WHEN
    const { container } = render(<NodeMenu object={null as never} toolbar={false} />);

    // THEN
    expect(container.firstChild).toBeNull();
  });

  it("given object without metadata should render null component", () => {
    // WHEN
    const { container } = render(<NodeMenu object={{}} toolbar={false} />);

    // THEN
    expect(container.firstChild).toBeNull();
  });

  it("given non well formed object should render null component", () => {
    // GIVEN
    const object = {
      metadata: {},
    };

    // WHEN
    const { container } = render(<NodeMenu object={object} toolbar={false} />);

    // THEN
    expect(container.firstChild).toBeNull();
  });

  it("given unschedulable node should render cordon menu", () => {
    // GIVEN
    const nodeName = "nodeName";
    const object = {
      metadata: {
        name: nodeName,
        selfLink: "selfLink",
      },
      spec: {
        unschedulable: false,
      },
    };

    // WHEN
    expect(() => {
      render(<NodeMenu object={object} toolbar={false} />);
    }).not.toThrow();

    // THEN
    const menuItem = screen.getAllByTestId("menu-item-testid");

    expect(menuItem[0].querySelectorAll("span")[1]).toHaveTextContent("Shell");
    expect(menuItem[1].querySelectorAll("span")[1]).toHaveTextContent("Cordon");
    expect(menuItem[2].querySelectorAll("span")[1]).toHaveTextContent("Drain");
  });

  it("given schedulable node should render uncordon menu", () => {
    // GIVEN
    const nodeName = "nodeName";
    const object = {
      metadata: {
        name: nodeName,
        selfLink: "selfLink",
      },
      spec: {
        unschedulable: true,
      },
    };

    // WHEN
    expect(() => {
      render(<NodeMenu object={object} toolbar={false} />);
    }).not.toThrow();

    // THEN
    const menuItem = screen.getAllByTestId("menu-item-testid");

    expect(menuItem[0].querySelectorAll("span")[1]).toHaveTextContent("Shell");
    expect(menuItem[1].querySelectorAll("span")[1]).toHaveTextContent("Uncordon");
    expect(menuItem[2].querySelectorAll("span")[1]).toHaveTextContent("Drain");
  });

  it("click on Shell menu should execute createTerminalTabMock", () => {
    // GIVEN
    const nodeName = "nodeName";
    const object = {
      metadata: {
        name: nodeName,
        selfLink: "selfLink",
      },
      spec: {
        unschedulable: false,
      },
    };

    // WHEN
    expect(() => {
      render(<NodeMenu object={object} toolbar={false} />);
    }).not.toThrow();

    // THEN
    const menuItem = screen.getAllByTestId("menu-item-testid");

    fireEvent.click(menuItem[0]);
    expect(createTerminalTabMock).toHaveBeenCalledWith({
      title: `Node: ${nodeName}`,
      node: nodeName,
    });
    expect(hideDetailsMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { title: "Cordon", unschedulable: false, patched: true },
    { title: "Uncordon", unschedulable: true, patched: false },
  ])("click on $title menu should patch the node without a terminal", async ({ title, unschedulable, patched }) => {
    // GIVEN
    const object = {
      metadata: {
        name: "nodeName",
        selfLink: "selfLink",
      },
      spec: {
        unschedulable,
      },
    };

    // WHEN
    render(<NodeMenu object={object} toolbar={false} />);

    const menuItem = screen.getAllByTestId("menu-item-testid");

    expect(menuItem[1].querySelectorAll("span")[1]).toHaveTextContent(title);
    fireEvent.click(menuItem[1]);

    // THEN
    await waitFor(() => {
      expect(patchNodeMock).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ name: "nodeName" }) }),
        { spec: { unschedulable: patched } },
        "merge",
      );
    });

    expect(sendCommandMock).not.toHaveBeenCalled();
    expect(createTerminalTabMock).not.toHaveBeenCalled();
    expect(showErrorNotificationMock).not.toHaveBeenCalled();
  });

  it("shows an error notification when the node cannot be patched", async () => {
    // GIVEN
    patchNodeMock.mockRejectedValue(new Error("nodes is forbidden"));

    const object = {
      metadata: {
        name: "nodeName",
        selfLink: "selfLink",
      },
      spec: {
        unschedulable: false,
      },
    };

    // WHEN
    render(<NodeMenu object={object} toolbar={false} />);
    fireEvent.click(screen.getAllByTestId("menu-item-testid")[1]);

    // THEN
    await waitFor(() => {
      expect(showErrorNotificationMock).toHaveBeenCalledWith("Failed to cordon node nodeName: nodes is forbidden");
    });
  });

  it("does not notify again of an error the API has already notified of", async () => {
    // GIVEN
    const error = new JsonApiErrorParsed({ message: "nodes is forbidden" } as never, ["nodes is forbidden"]);

    error.isUsedForNotification = true;
    patchNodeMock.mockRejectedValue(error);

    const object = {
      metadata: {
        name: "nodeName",
        selfLink: "selfLink",
      },
      spec: {
        unschedulable: false,
      },
    };

    // WHEN
    render(<NodeMenu object={object} toolbar={false} />);
    fireEvent.click(screen.getAllByTestId("menu-item-testid")[1]);

    // THEN
    await waitFor(() => {
      expect(patchNodeMock).toHaveBeenCalled();
    });
    await Promise.resolve();

    expect(showErrorNotificationMock).not.toHaveBeenCalled();
  });

  it("click on Drain menu should execute sendCommandMock", async () => {
    // GIVEN
    const nodeName = "nodeName";
    const object = {
      metadata: {
        name: nodeName,
        selfLink: "selfLink",
      },
      spec: {
        unschedulable: false,
      },
    };

    // WHEN
    expect(() => {
      render(<NodeMenu object={object} toolbar={false} />);
    }).not.toThrow();

    // THEN
    const menuItem = screen.getAllByTestId("menu-item-testid");

    expect(menuItem[2].querySelectorAll("span")[1]).toHaveTextContent("Drain");
    fireEvent.click(menuItem[2]);

    await waitFor(() => {
      expect(sendCommandMock).toHaveBeenCalledWith(
        `kubectl drain ${nodeName} --delete-emptydir-data --ignore-daemonsets --force`,
        {
          enter: true,
          newTab: true,
        },
      );
    });

    expect(openConfirmDialogMock).toHaveBeenCalledTimes(1);
    expect(hideDetailsMock).toHaveBeenCalledTimes(1);
  });
});
