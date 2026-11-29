/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import navigateToExtensionsInjectable from "../../common/front-end-routing/routes/extensions/navigate-to-extensions.injectable";
import internalCommandsInjectable from "../../renderer/components/command-palette/registered-commands/internal-commands.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";
import bindProtocolAddRouteHandlersInjectable from "../../renderer/protocol-handler/bind-protocol-add-route-handlers/bind-protocol-add-route-handlers.injectable";
import lensProtocolRouterRendererInjectable from "../../renderer/protocol-handler/lens-protocol-router-renderer/lens-protocol-router-renderer.injectable";
import currentPathInjectable from "../../renderer/routes/current-path.injectable";

import type { RenderResult } from "@testing-library/react";

import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

// TODO: Make components free of side effects by making them deterministic
vi.mock("../../renderer/components/input/input");

describe("extensions - navigation to the tabs", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;

  const windowDi = () => builder.applicationWindow.only.di;
  const currentPath = () => windowDi().inject(currentPathInjectable).get();
  const shownTab = () => {
    const selected = rendered.queryByRole("tab", { selected: true })?.textContent;
    const marketplaceShown = rendered.queryByTestId("marketplace-extensions") !== null;

    // The tab that is marked must be the one whose content is shown.
    expect(marketplaceShown).toBe(selected === "Marketplace");

    return selected?.toLowerCase();
  };

  beforeEach(async () => {
    localStorage.clear();
    builder = getApplicationBuilder();
    rendered = await builder.render();
  });

  it("opens the installed tab at /extensions/installed", () => {
    act(() => windowDi().inject(navigateToExtensionsInjectable)("installed"));

    expect(currentPath()).toBe("/extensions/installed");
    expect(shownTab()).toBe("installed");
  });

  it("opens the marketplace tab at /extensions/marketplace", () => {
    act(() => windowDi().inject(navigateToExtensionsInjectable)("marketplace"));

    expect(currentPath()).toBe("/extensions/marketplace");
    expect(shownTab()).toBe("marketplace");
  });

  it("opens /extensions on the installed tab the first time", () => {
    act(() => windowDi().inject(navigateToExtensionsInjectable)());

    expect(currentPath()).toBe("/extensions");
    expect(shownTab()).toBe("installed");
  });

  it("puts the tab that is clicked in the path", () => {
    act(() => windowDi().inject(navigateToExtensionsInjectable)());
    fireEvent.click(rendered.getByRole("tab", { name: "Marketplace" }));

    expect(currentPath()).toBe("/extensions/marketplace");
    expect(shownTab()).toBe("marketplace");
  });

  it("opens /extensions on the tab that a link opened last", () => {
    const navigateToExtensions = windowDi().inject(navigateToExtensionsInjectable);

    act(() => navigateToExtensions("marketplace"));
    act(() => builder.preferences.navigate());
    act(() => navigateToExtensions());

    expect(shownTab()).toBe("marketplace");
  });

  it("treats a segment that is no tab as /extensions", () => {
    act(() => windowDi().inject(navigateToExtensionsInjectable)());
    act(() => builder.preferences.navigateTo({ path: "/extensions/:tab?" } as never, { parameters: { tab: "other" } }));

    expect(shownTab()).toBe("installed");
  });

  it.each(["installed", "marketplace"] as const)("opens the %s tab from its freelens:// link", (tab) => {
    const router = windowDi().inject(lensProtocolRouterRendererInjectable);

    windowDi().inject(bindProtocolAddRouteHandlersInjectable)();

    // Main matches the link and hands it to the renderer, which runs the handler.
    act(() => {
      (router as unknown as { _routeToInternal: (url: URL) => unknown })._routeToInternal(
        new URL(`freelens://app/extensions/${tab}`),
      );
    });

    expect(currentPath()).toBe(`/extensions/${tab}`);
    expect(shownTab()).toBe(tab);
  });

  it.each([
    ["app.showInstalledExtensions", "Extensions: Installed", "installed"],
    ["app.showMarketplace", "Extensions: Marketplace", "marketplace"],
  ] as const)("has the command %s, %s, in the palette", (id, title, tab) => {
    const command = windowDi()
      .inject(internalCommandsInjectable)
      .find((each) => each.id === id);

    expect(command?.title).toBe(title);

    act(() => command?.action({ entity: undefined as never, navigate: vi.fn() }));

    expect(shownTab()).toBe(tab);
  });
});
