/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import hostedClusterIdInjectable from "../../../renderer/cluster-frame-context/hosted-cluster-id.injectable";
import dockStoreInjectable from "../../../renderer/components/dock/dock/store.injectable";
import dockTabsOfExtensionInjectable from "../../../renderer/components/dock/extension-tabs/dock-tabs-of-extension.injectable";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";

import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";

import type { LensRendererExtension } from "../../../extensions/lens-renderer-extension";
import type { DockStore } from "../../../renderer/components/dock/dock/store";
import type {
  DockTabContentProps,
  DockTabIconProps,
} from "../../../renderer/components/dock/extension-tabs/dock-tab-registration";
import type { ApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";

describe("dock tabs of extensions", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;
  let dockStore: DockStore;
  let extension: LensRendererExtension;
  let options: Parameters<ApplicationBuilder["extensions"]["enable"]>[0];
  let canClose: Mock<(tabId: string) => Promise<boolean>>;
  let onClose: Mock<(tabId: string) => void>;

  const open = (title?: string) => {
    let id = "";

    act(() => {
      id = extension.openDockTab("chat", { title });
    });

    return id;
  };
  const click = async (element: HTMLElement) => {
    await act(async () => {
      fireEvent.click(element);
    });
  };
  const ownTitles = () => extension.getDockTabs().map(({ title }) => title);

  beforeEach(async () => {
    builder = getApplicationBuilder();
    builder.setEnvironmentToClusterFrame();
    canClose = vi.fn(async () => true);
    onClose = vi.fn();
    options = {
      id: "some-extension-id",
      name: "some-extension-name",
      rendererOptions: {
        dockTabs: [
          {
            id: "chat",
            title: "Chat",
            components: {
              Content: ({ tabId }: DockTabContentProps) => <div data-testid="chat-content">{tabId}</div>,
              Icon: ({ tabId }: DockTabIconProps) => <i data-testid="chat-icon">{tabId}</i>,
            },
            menuItem: { title: "New chat" },
            canClose,
            onClose,
          },
        ],
      },
    };
    rendered = await builder.render();
    await act(async () => builder.extensions.enable(options));
    dockStore = builder.applicationWindow.only.di.inject(dockStoreInjectable);
    extension = builder.extensions.get("some-extension-id").applicationWindows.only;
  });

  it("opens a tab with its icon and its content, and tells about it", () => {
    const id = open("Pod web-1");

    expect(rendered.getByTestId("chat-content")).toHaveTextContent(id);
    expect(rendered.getByTestId("chat-icon")).toHaveTextContent(id);
    expect(extension.getDockTabs()).toEqual([{ id, registrationId: "chat", title: "Pod web-1", selected: true }]);
  });

  it("numbers the tabs that are opened without a title", () => {
    open();
    open("Pod web-1");
    open();

    expect(ownTitles()).toEqual(["Chat", "Pod web-1", "Chat (2)"]);
  });

  it("opens a tab from the menu of the dock", async () => {
    await click(rendered.container.querySelector<HTMLElement>(".new-dock-tab")!);
    await click(rendered.getByText("New chat"));

    expect(ownTitles()).toEqual(["Chat"]);
  });

  it("selects and renames its tabs, and leaves those of the host alone", () => {
    const first = open();

    open();
    act(() => {
      extension.selectDockTab(first);
      extension.renameDockTab(first, "Renamed");
      extension.renameDockTab("terminal", "Renamed");
      extension.closeDockTab("terminal");
    });

    expect(rendered.getByTestId("chat-content")).toHaveTextContent(first);
    expect(dockStore.tabs.map(({ title }) => title)).toEqual(["Terminal", "Renamed", "Chat (2)"]);
  });

  it("keeps a tab that the extension does not let the user close", async () => {
    const id = open();

    canClose.mockResolvedValue(false);
    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));

    expect(canClose).toHaveBeenCalledWith(id);
    expect(ownTitles()).toEqual(["Chat"]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks once while the question waits, and closes the tab after it", async () => {
    const id = open();
    const answer = Promise.withResolvers<boolean>();

    canClose.mockReturnValue(answer.promise);
    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));
    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));
    expect(canClose).toHaveBeenCalledTimes(1);

    await act(async () => answer.resolve(true));
    expect(ownTitles()).toEqual([]);
    expect(onClose).toHaveBeenCalledExactlyOnceWith(id);
  });

  it("asks about one tab at a time when all are closed, and keeps the refused one", async () => {
    const first = open();
    const second = open();

    canClose.mockImplementation(async (tabId) => tabId === second);
    await act(async () => dockStore.closeAllTabs());

    expect(canClose.mock.calls).toEqual([[first], [second]]);
    expect(dockStore.tabs.map(({ id }) => id)).toEqual([first]);
  });

  it("closes a tab whose question fails", async () => {
    const id = open();

    canClose.mockRejectedValue(new Error("some error"));
    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));

    expect(ownTitles()).toEqual([]);
  });

  it("closes a tab of its own without asking", () => {
    const id = open();

    act(() => extension.closeDockTab(id));

    expect(canClose).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(id);
  });

  it("keeps the tab while the extension is disabled, and lets the user close it", async () => {
    const id = open();

    await act(async () => builder.extensions.disable(options));

    expect(rendered.queryByTestId("chat-content")).not.toBeInTheDocument();
    expect(rendered.getByText("The extension of this tab is not available.")).toBeInTheDocument();

    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));

    expect(dockStore.tabs.map((tab) => tab.id)).toEqual(["terminal"]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("throws in a frame without a cluster", () => {
    const di = getDiForUnitTesting();

    di.override(hostedClusterIdInjectable, () => undefined);

    expect(() => di.inject(dockTabsOfExtensionInjectable)("some-extension").get()).toThrow("only in a cluster frame");
  });

  it("refuses a kind that is not registered", () => {
    expect(() => extension.openDockTab("other")).toThrow('has no "other" in its dockTabs');
  });
});
