/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { computed } from "mobx";
import { describe, expect, it, vi } from "vitest";
import { getWelcomeMenuItems } from "./get-welcome-menu-items";

describe("getWelcomeMenuItems", () => {
  const setUp = () => {
    const navigateToExtensions = vi.fn();
    const items = getWelcomeMenuItems({
      extensions: computed(() => []),
      navigateToCatalog: vi.fn(),
      navigateToTerminal: vi.fn(),
      navigateToExtensions,
    }).get();

    return { items, navigateToExtensions };
  };

  it("offers the marketplace of extensions after the items of the application", () => {
    const { items } = setUp();

    expect(items.map(({ title }) => title)).toEqual([
      "Browse Clusters in Catalog",
      "Open a Terminal",
      "Extensions Marketplace",
    ]);
  });

  it("opens the Marketplace tab of the extensions page", () => {
    const { items, navigateToExtensions } = setUp();

    items.find(({ title }) => title === "Extensions Marketplace")?.click();

    expect(navigateToExtensions).toHaveBeenCalledWith("marketplace");
  });
});
