/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent } from "@testing-library/react";
import { autorun, computed, observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import activeKubernetesClusterInjectable from "../../../renderer/cluster-frame-context/active-kubernetes-cluster.injectable";
import hostedClusterIdInjectable from "../../../renderer/cluster-frame-context/hosted-cluster-id.injectable";
import confirmInjectable from "../../../renderer/components/confirm-dialog/confirm.injectable";
import dockStoreInjectable from "../../../renderer/components/dock/dock/store.injectable";
import dockTabsOfExtensionInjectable from "../../../renderer/components/dock/extension-tabs/dock-tabs-of-extension.injectable";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";

import type { RenderResult } from "@testing-library/react";
import type { IObservableValue } from "mobx";
import type { Mock } from "vitest";

import type { KubernetesCluster } from "../../../common/catalog-entities";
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
  let enabled: IObservableValue<boolean>;
  let clusterIsShown: IObservableValue<boolean>;
  let contentParams: DockTabContentProps["params"][];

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
    clusterIsShown = observable.box(true);
    builder.beforeWindowStart(({ windowDi }) => {
      const cluster = {
        getId: () => "some-cluster-id",
        get status() {
          return { active: clusterIsShown.get() };
        },
      } as KubernetesCluster;

      windowDi.override(activeKubernetesClusterInjectable, () => computed(() => cluster));
    });
    canClose = vi.fn(async () => true);
    onClose = vi.fn();
    enabled = observable.box(true);
    contentParams = [];
    options = {
      id: "some-extension-id",
      name: "some-extension-name",
      rendererOptions: {
        dockTabs: [
          {
            id: "chat",
            title: "Chat",
            components: {
              Content: ({ tabId, params }: DockTabContentProps) => {
                contentParams.push(params);

                return <div data-testid="chat-content">{tabId}</div>;
              },
              Icon: ({ tabId }: DockTabIconProps) => <i data-testid="chat-icon">{tabId}</i>,
            },
            enabled: computed(() => enabled.get()),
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
    expect(extension.getDockTabs()).toEqual([
      { id, registrationId: "chat", title: "Pod web-1", params: {}, selected: true, notification: undefined },
    ]);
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

  it("does not ask about a tab that was closed while another one was asked about", async () => {
    const first = open();
    const second = open();

    onClose.mockImplementationOnce(() => extension.closeDockTab(second));
    await act(async () => dockStore.closeAllTabs());

    expect(canClose.mock.calls).toEqual([[first]]);
    expect(ownTitles()).toEqual([]);
  });

  it("asks about one tab after another in the dialog of the host", async () => {
    const first = open();
    const second = open();
    const confirm = builder.applicationWindow.only.di.inject(confirmInjectable);

    canClose.mockImplementation((tabId) => confirm({ message: `Close ${tabId}?` }));
    await act(async () => dockStore.closeAllTabs());
    expect(rendered.getByText(`Close ${first}?`)).toBeInTheDocument();
    await click(rendered.getByTestId("confirm"));
    expect(rendered.getByText(`Close ${second}?`)).toBeInTheDocument();
    await click(rendered.getByTestId("confirm"));

    expect(dockStore.tabs).toEqual([]);
  });

  it("keeps a tab whose question another one replaced, and asks again", async () => {
    const id = open();
    const confirm = builder.applicationWindow.only.di.inject(confirmInjectable);

    canClose.mockImplementation(() => confirm({ message: "Close the chat?" }));
    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));
    await act(async () => {
      void confirm({ message: "Something else?" });
    });
    await click(rendered.getByTestId("confirm"));
    expect(ownTitles()).toEqual(["Chat"]);

    await click(rendered.getByTestId(`dock-tab-close-for-${id}`));
    await click(rendered.getByTestId("confirm"));
    expect(ownTitles()).toEqual([]);
  });

  it("saves the params of a tab as JSON, and passes the same ones to the content", () => {
    const params = { namespace: "default", name: "web-1", containers: ["app"], missing: undefined };

    act(() => {
      extension.openDockTab("chat", { params: params as never });
      params.containers.push("sidecar");
    });
    act(() => {
      dockStore.height += 1;
      extension.renameDockTab(extension.getDockTabs()[0].id, "Renamed");
    });

    const saved = { namespace: "default", name: "web-1", containers: ["app"] };

    expect(extension.getDockTabs()).toMatchObject([{ title: "Renamed", params: saved }]);
    expect(Object.keys(extension.getDockTabs()[0].params)).not.toContain("missing");
    expect(contentParams.at(-1)).toEqual(saved);
    expect(new Set(contentParams).size).toBe(1);
  });

  it("tells the observers of the tabs about a rename, but not about a resize", () => {
    const id = open();
    const titles: string[][] = [];
    const stop = autorun(() => titles.push(ownTitles()));

    act(() => {
      dockStore.height += 1;
    });
    act(() => extension.renameDockTab(id, "Renamed"));
    stop();

    expect(titles).toEqual([["Chat"], ["Renamed"]]);
  });

  it("keeps the tabs of a kind that is not enabled, without its content and its item", async () => {
    open();
    act(() => runInAction(() => enabled.set(false)));

    expect(rendered.queryByTestId("chat-content")).not.toBeInTheDocument();
    expect(ownTitles()).toEqual(["Chat"]);
    expect(() => extension.openDockTab("chat")).toThrow("is not enabled");

    await click(rendered.container.querySelector<HTMLElement>(".new-dock-tab")!);
    expect(rendered.queryByText("New chat")).not.toBeInTheDocument();

    act(() => runInAction(() => enabled.set(true)));
    expect(rendered.getByTestId("chat-content")).toBeInTheDocument();
  });

  describe("the dot of a tab", () => {
    const notify = (...args: Parameters<LensRendererExtension["notifyDockTab"]>) =>
      act(() => extension.notifyDockTab(...args));
    const hasDot = (tabId: string) => {
      const dot = rendered.queryByTestId(`dock-tab-notification-for-${tabId}`);

      expect(Boolean(extension.getDockTabs().find(({ id }) => id === tabId)?.notification)).toBe(Boolean(dot));

      return Boolean(dot);
    };

    it("stays on a tab until the user selects it", async () => {
      const first = open();
      const second = open();

      notify(first);
      expect([hasDot(first), hasDot(second)]).toEqual([true, false]);

      await click(rendered.getByTestId(`dock-tab-for-${first}`));
      await click(rendered.getByTestId(`dock-tab-for-${second}`));
      expect(hasDot(first)).toBe(false);
    });

    it("is not added to the tab that is shown", () => {
      const id = open();

      notify(id);

      expect(hasDot(id)).toBe(false);
    });

    it("stays on the selected tab until the dock is opened", () => {
      const id = open();

      act(() => dockStore.close());
      notify(id);
      expect(hasDot(id)).toBe(true);

      act(() => dockStore.open());
      expect(hasDot(id)).toBe(false);
    });

    it("stays on the selected tab until its cluster is shown again", () => {
      const id = open();

      act(() => runInAction(() => clusterIsShown.set(false)));
      notify(id);
      expect(hasDot(id)).toBe(true);

      act(() => runInAction(() => clusterIsShown.set(true)));
      expect(hasDot(id)).toBe(false);
    });

    it("changes only to a stronger level, until the user sees the tab", async () => {
      const id = open();
      const other = open();
      const levelAfter = (level?: "info" | "warning" | "error") => {
        notify(id, level && { level });

        const { notification } = extension.getDockTabs()[0];

        expect(rendered.getByTestId(`dock-tab-notification-for-${id}`)).toHaveClass(String(notification));

        return notification;
      };

      expect([levelAfter(), levelAfter("warning"), levelAfter("info")]).toEqual(["info", "warning", "warning"]);
      expect([levelAfter("error"), levelAfter("warning")]).toEqual(["error", "error"]);

      await click(rendered.getByTestId(`dock-tab-for-${id}`));
      await click(rendered.getByTestId(`dock-tab-for-${other}`));
      expect(levelAfter()).toBe("info");
    });

    it("is not added to a tab of the host", () => {
      open();
      notify("terminal");

      expect(rendered.queryByTestId("dock-tab-notification-for-terminal")).not.toBeInTheDocument();
    });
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
    expect(rendered.getByText("The content of this tab is not available.")).toBeInTheDocument();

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
