/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import platformInjectable from "../../../../common/vars/platform.injectable";
import { type ApplicationBuilder, getApplicationBuilder } from "../../test-utils/get-application-builder";

import type { RenderResult } from "@testing-library/react";

describe("<SidebarSearch/> in the cluster sidebar", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;

  const renderOn = async (platform: "darwin" | "linux") => {
    builder = getApplicationBuilder().setEnvironmentToClusterFrame();

    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.override(platformInjectable, () => platform);
    });

    rendered = await builder.render();
  };

  describe("when on linux", () => {
    beforeEach(async () => {
      await renderOn("linux");
    });

    it("renders the entry between the cluster header and the sidebar items", () => {
      const sidebar = rendered.getByTestId("cluster-sidebar");
      const search = rendered.getByTestId("sidebar-search");

      expect(search.parentElement).toBe(sidebar);
      expect(search.previousElementSibling).toBe(sidebar.firstElementChild);
      expect(search.nextElementSibling?.querySelector('[data-testid^="sidebar-item-"]')).not.toBeNull();
    });

    it("is a button named after its visible label", () => {
      const search = rendered.getByRole("button", { name: "Search" });

      expect(search).toBe(rendered.getByTestId("sidebar-search"));
      expect(search).toHaveAttribute("type", "button");
      expect(search).toHaveAttribute("title", "Open the command palette");
    });

    it("shows the Ctrl shortcut of the command palette", () => {
      expect(rendered.getByTestId("sidebar-search")).toHaveTextContent("Shift+Ctrl+P");
    });

    it("announces the Control shortcut of the command palette", () => {
      expect(rendered.getByTestId("sidebar-search")).toHaveAttribute("aria-keyshortcuts", "Shift+Control+P");
    });

    it("does not show the command palette yet", () => {
      expect(rendered.queryByTestId("command-container")).toBeNull();
    });

    describe("when clicking the entry", () => {
      beforeEach(() => {
        fireEvent.click(rendered.getByTestId("sidebar-search"));
      });

      it("shows the command palette", () => {
        expect(rendered.queryByTestId("command-container")).toBeInTheDocument();
      });
    });
  });

  describe("when on macOS", () => {
    beforeEach(async () => {
      await renderOn("darwin");
    });

    it("shows the Cmd shortcut of the command palette", () => {
      expect(rendered.getByTestId("sidebar-search")).toHaveTextContent("Shift+Cmd+P");
    });

    it("announces the Meta shortcut of the command palette", () => {
      expect(rendered.getByTestId("sidebar-search")).toHaveAttribute("aria-keyshortcuts", "Shift+Meta+P");
    });
  });
});
