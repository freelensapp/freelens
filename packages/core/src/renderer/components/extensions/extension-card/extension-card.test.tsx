/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "@testing-library/jest-dom/vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import openLinkInBrowserInjectable from "../../../../common/utils/open-link-in-browser.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { ExtensionCard } from "./extension-card";

import type { Mock } from "vitest";

import type { InstalledExtension } from "../../../../extensions/installed-extension";
import type { DiRender } from "../../test-utils/renderFor";
import type { MarketplaceExtension } from "../marketplace-extensions/marketplace-extensions.injectable";
import type { ExtensionCardProps } from "./extension-card";

const sha256 = "a6031c00b344537f1c7a053750e0897a2ffee5a97de7b6e54a5067922b736494";

const entry: MarketplaceExtension = {
  id: "my-extension",
  packageName: "@jane-doe/my-extension",
  displayName: "My Extension",
  summary: "Does one thing.",
  description: "Does **one** thing, well.",
  tier: "community",
  version: { version: "2.1.0", freelens: "^2.1.0", sha256, provenance: false },
  latestVersion: { version: "2.1.0", freelens: "^2.1.0", sha256, provenance: false },
  homepage: "https://example.com/my-extension",
  repository: "https://github.com/jane-doe/freelens-my-extension",
  authors: [],
};

const installed = (manifest: Partial<InstalledExtension["manifest"]> & Record<string, unknown> = {}) =>
  ({
    id: "/extensions/my-extension/package.json",
    manifest: {
      name: "@jane-doe/my-extension",
      version: "2.0.0",
      engines: { freelens: "^2.0.0" },
      ...manifest,
    },
    absolutePath: "/extensions/my-extension",
    manifestPath: "/extensions/my-extension/package.json",
    isEnabled: true,
    isCompatible: true,
    isManaged: true,
    isVerified: true,
  }) as InstalledExtension;

describe("ExtensionCard", () => {
  let render: DiRender;
  let openLinkInBrowser: Mock;
  let onInstall: Mock;
  let onReinstall: Mock;

  const renderCard = (props: Partial<ExtensionCardProps>) =>
    render(
      <ExtensionCard
        onInstall={onInstall}
        onUpdate={vi.fn()}
        onReinstall={onReinstall}
        onUninstall={vi.fn()}
        onEnable={vi.fn()}
        onDisable={vi.fn()}
        {...props}
      />,
    );

  const details = () => screen.getByTestId("extension-details").closest("[data-collapsed], [id]");
  const isExpanded = () => !details()?.hasAttribute("data-collapsed");

  beforeEach(() => {
    const di = getDiForUnitTesting();

    render = renderFor(di);
    openLinkInBrowser = vi.fn();
    onInstall = vi.fn();
    onReinstall = vi.fn();
    di.override(openLinkInBrowserInjectable, () => openLinkInBrowser);
  });

  it("starts collapsed, with the details out of the reach of the keyboard", () => {
    renderCard({ entry });

    expect(isExpanded()).toBe(false);
    expect(details()).toHaveAttribute("inert");
    expect(screen.getByTestId("extension-card-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  it("expands on a click on the card and collapses on the next one", () => {
    renderCard({ entry });

    fireEvent.click(screen.getByText("Does one thing."));

    expect(isExpanded()).toBe(true);
    expect(details()).not.toHaveAttribute("inert");
    expect(screen.getByTestId("extension-card-toggle")).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByText("Does one thing."));

    expect(isExpanded()).toBe(false);
  });

  it("expands and collapses with its button, for the keyboard", () => {
    renderCard({ entry });

    const toggle = screen.getByTestId("extension-card-toggle");

    fireEvent.click(toggle);
    expect(isExpanded()).toBe(true);
    expect(toggle).toHaveAccessibleName("Hide details");
    expect(screen.getByTestId("extension-details").closest("[id]")).toHaveAttribute(
      "id",
      toggle.getAttribute("aria-controls"),
    );

    fireEvent.click(toggle);
    expect(isExpanded()).toBe(false);
  });

  it("leaves a click on its action button to the button", () => {
    renderCard({ entry });

    fireEvent.click(screen.getByRole("button", { name: "Install" }));

    expect(onInstall).toHaveBeenCalledTimes(1);
    expect(isExpanded()).toBe(false);
  });

  it("does not expand when the click ends a selection of its text", () => {
    renderCard({ entry });
    vi.spyOn(globalThis, "getSelection").mockReturnValue({ toString: () => "one thing" } as Selection);

    fireEvent.click(screen.getByText("Does one thing."));

    expect(isExpanded()).toBe(false);
  });

  it("shows the description of a marketplace entry as Markdown, its links and the Freelens it needs", () => {
    renderCard({ entry, installed: installed() });

    const shown = screen.getByTestId("extension-details");

    expect(within(shown).getByText("one", { selector: "strong" })).toBeInTheDocument();
    expect(within(shown).getByTestId("extension-freelens-installed")).toHaveTextContent("^2.0.0 for v2.0.0 installed");
    expect(within(shown).getByTestId("extension-freelens-marketplace")).toHaveTextContent(
      "^2.1.0 for v2.1.0 in the marketplace",
    );

    fireEvent.click(within(shown).getByTestId("extension-homepage"));
    fireEvent.click(within(shown).getByTestId("extension-repository"));

    expect(openLinkInBrowser).toHaveBeenNthCalledWith(1, "https://example.com/my-extension");
    expect(openLinkInBrowser).toHaveBeenNthCalledWith(2, "https://github.com/jane-doe/freelens-my-extension");
  });

  it("separates the description from the links and versions", () => {
    renderCard({ entry });

    const shown = screen.getByTestId("extension-details");

    expect(within(shown).getByRole("separator")).toBeInTheDocument();
  });

  it("has nothing to separate when there is no description", () => {
    renderCard({ entry: { ...entry, description: undefined } });

    expect(within(screen.getByTestId("extension-details")).queryByRole("separator")).not.toBeInTheDocument();
  });

  it("offers Install in the menu of an extension that is not installed", () => {
    renderCard({ entry });

    fireEvent.click(screen.getByTestId("icon-for-extension-card-menu"));

    expect(isExpanded()).toBe(false);
    expect(screen.queryByText("Uninstall")).not.toBeInTheDocument();
    expect(screen.queryByText("Disable")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Install", { selector: ".title" }));

    expect(onInstall).toHaveBeenCalledTimes(1);
    expect(isExpanded()).toBe(false);
  });

  it("offers Reinstall in the menu of an installed extension of the marketplace", () => {
    renderCard({ entry, installed: installed() });

    fireEvent.click(screen.getByTestId("icon-for-extension-card-menu"));
    fireEvent.click(screen.getByText("Reinstall", { selector: ".title" }));

    expect(onReinstall).toHaveBeenCalledTimes(1);
  });

  it("does not offer Reinstall for an extension that is not in the marketplace", () => {
    renderCard({ installed: installed() });

    fireEvent.click(screen.getByTestId("icon-for-extension-card-menu"));

    expect(screen.getByText("Uninstall", { selector: ".title" })).toBeInTheDocument();
    expect(screen.queryByText("Reinstall")).not.toBeInTheDocument();
  });

  it("does not offer Reinstall for an extension that is not installed", () => {
    renderCard({ entry });

    fireEvent.click(screen.getByTestId("icon-for-extension-card-menu"));

    expect(screen.queryByText("Reinstall")).not.toBeInTheDocument();
  });

  it("offers nothing in the menu while the extension is installed", () => {
    renderCard({ entry, isInstalling: true });

    fireEvent.click(screen.getByTestId("icon-for-extension-card-menu"));

    expect(screen.getByText("Install", { selector: ".title" })).toHaveAttribute("aria-disabled", "true");
  });

  it("does not repeat the summary when the entry has no description", () => {
    renderCard({ entry: { ...entry, description: undefined } });

    expect(screen.getAllByText("Does one thing.")).toHaveLength(1);
  });

  it("does not repeat a description of a package.json that the summary shows in full", () => {
    renderCard({ installed: installed({ description: "Short and sweet." }) });

    expect(screen.getAllByText("Short and sweet.")).toHaveLength(1);
  });

  it("shows an extension from outside the marketplace with the fields of its package.json", () => {
    renderCard({
      installed: installed({
        description: "A long description\nof two lines.",
        homepage: "https://example.org",
        repository: { type: "git", url: "git+https://github.com/jane-doe/freelens-my-extension.git" },
      }),
    });

    const shown = screen.getByTestId("extension-details");

    expect(within(shown).getByText(/A long description\s+of two lines\./)).toBeInTheDocument();
    expect(within(shown).getByTestId("extension-homepage")).toHaveTextContent("https://example.org");
    expect(within(shown).getByTestId("extension-repository")).toHaveTextContent(
      "https://github.com/jane-doe/freelens-my-extension",
    );
    expect(within(shown).queryByTestId("extension-freelens-marketplace")).not.toBeInTheDocument();
  });

  describe("the source", () => {
    const sourceOf = () => {
      const source = screen.getByTestId("extension-source");

      return [source.closest("dd")?.previousElementSibling?.textContent, source.textContent];
    };

    it("is the package and version the marketplace installs from npm", () => {
      renderCard({ entry });

      expect(sourceOf()).toEqual(["Package", "@jane-doe/my-extension@2.1.0"]);
    });

    it("is the URL of the tarball the marketplace installs from it", () => {
      const url = "https://github.com/jane-doe/freelens-my-extension/releases/download/v2.1.0/my-extension.tgz";

      const version = { version: "2.1.0", freelens: "^2.1.0", url, sha256, provenance: false };

      renderCard({ entry: { ...entry, version, latestVersion: version } });

      expect(sourceOf()).toEqual(["URL", url]);
    });

    it.each([
      [
        { kind: "registry", name: "@jane-doe/my-extension", version: "2.0.0" },
        "Package",
        "@jane-doe/my-extension@2.0.0",
      ],
      [{ kind: "url", url: "https://example.com/my-extension.tgz" }, "URL", "https://example.com/my-extension.tgz"],
      [{ kind: "file", path: "/tmp/my-extension.tgz" }, "File", "/tmp/my-extension.tgz"],
      [{ kind: "directory", path: "/src/my-extension" }, "Directory", "/src/my-extension"],
    ] as const)("of an installed extension is what its install recorded: %o", (installedSource, label, value) => {
      renderCard({ entry, installed: installed(), installedSource });

      expect(sourceOf()).toEqual([label, value]);
    });

    it("can be copied", async () => {
      const writeText = vi.fn(async () => {});

      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      renderCard({ entry, installed: installed(), installedSource: { kind: "directory", path: "/src/my-extension" } });

      // The icon shows its feedback once the clipboard has taken the text.
      await act(async () => fireEvent.click(screen.getByTestId("extension-source-copy")));

      expect(writeText).toHaveBeenCalledWith("/src/my-extension");
    });

    it("of an installed extension without a record is its package and version", () => {
      renderCard({ installed: installed() });

      expect(sourceOf()).toEqual(["Package", "@jane-doe/my-extension@2.0.0"]);
    });
  });

  it("leaves out links of a package.json that are not https", () => {
    renderCard({ installed: installed({ homepage: "javascript:alert(1)", repository: "github:jane-doe/repo" }) });

    const shown = screen.getByTestId("extension-details");

    expect(within(shown).queryByTestId("extension-homepage")).not.toBeInTheDocument();
    expect(within(shown).queryByTestId("extension-repository")).not.toBeInTheDocument();
  });

  describe("the button that enables or disables an extension", () => {
    it("is not there for an extension that is not installed", () => {
      renderCard({ entry });

      expect(screen.queryByTestId("extension-toggle-button")).not.toBeInTheDocument();
    });

    it("disables an enabled extension, below the button that uninstalls or updates it", () => {
      const onDisable = vi.fn();

      renderCard({ entry, installed: installed(), onDisable });

      const toggle = screen.getByTestId("extension-toggle-button");

      expect(toggle).toHaveTextContent("Disable");
      expect(toggle).not.toHaveClass("primary");
      expect(screen.getByRole("button", { name: /^(Uninstall|Update)$/ }).compareDocumentPosition(toggle)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

      fireEvent.click(toggle);

      expect(onDisable).toHaveBeenCalledTimes(1);
      expect(isExpanded()).toBe(false);
    });

    it("enables a disabled extension, drawn like the button that installs one", () => {
      const onEnable = vi.fn();

      renderCard({ installed: { ...installed(), isEnabled: false }, onEnable });

      const toggle = screen.getByTestId("extension-toggle-button");

      expect(toggle).toHaveTextContent("Enable");
      expect(toggle).toHaveClass("primary");

      fireEvent.click(toggle);

      expect(onEnable).toHaveBeenCalledTimes(1);
    });

    it("cannot enable an extension that is not compatible with this Freelens", () => {
      renderCard({ installed: { ...installed(), isEnabled: false, isCompatible: false } });

      expect(screen.getByTestId("extension-toggle-button")).toBeDisabled();
    });

    it("waits while the extension is uninstalled", () => {
      renderCard({ installed: installed(), isUninstalling: true });

      expect(screen.getByTestId("extension-toggle-button")).toBeDisabled();
    });
  });

  describe("the verified icon", () => {
    const provenance = () => screen.getByTestId("extension-provenance");
    const tooltipOf = async (pattern: RegExp) => {
      fireEvent.mouseEnter(provenance());

      return screen.findByText(pattern);
    };

    it("is green for an offered version whose provenance is attested", async () => {
      const version = { ...entry.version!, provenance: true };

      renderCard({ entry: { ...entry, version, latestVersion: version } });

      expect(provenance()).toHaveAttribute("data-provenance", "attested");
      expect(await tooltipOf(/^Verified with provenance: it is installed only with the checksum/)).toBeInTheDocument();
    });

    it("is yellow for an offered version with only its checksum", async () => {
      renderCard({ entry });

      expect(provenance()).toHaveAttribute("data-provenance", "verified");
      expect(await tooltipOf(/^Verified: it is installed only with the checksum/)).toBeInTheDocument();
    });

    it("is green for an installed build that came with its provenance", async () => {
      renderCard({ entry, installed: installed({ version: "2.1.0" }), isInstalledAttested: true });

      expect(provenance()).toHaveAttribute("data-provenance", "attested");
      expect(
        await tooltipOf(/^Verified with provenance: its checksum was checked when it was installed/),
      ).toBeInTheDocument();
    });

    it("is about the installed build rather than the offered version", () => {
      const version = { ...entry.version!, provenance: true };

      renderCard({ entry: { ...entry, version, latestVersion: version }, installed: installed({ version: "2.1.0" }) });

      expect(provenance()).toHaveAttribute("data-provenance", "verified");
    });

    it("is red for an installed build without a checksum, whatever the marketplace says", () => {
      const version = { ...entry.version!, provenance: true };

      renderCard({
        entry: { ...entry, version, latestVersion: version },
        installed: { ...installed({ version: "2.1.0" }), isVerified: false },
        isInstalledAttested: true,
      });

      expect(provenance()).toHaveAttribute("data-provenance", "unverified");
    });
  });

  describe("the version pill", () => {
    const pill = () => screen.getByTestId("extension-version-pill");

    it("shows the version Update installs next to the installed one", () => {
      renderCard({ entry, installed: installed({ version: "2.0.0" }) });

      expect(pill()).toHaveTextContent("v2.0.0 → v2.1.0");
    });

    it("shows the installed version alone when it is the newest", () => {
      renderCard({ entry, installed: installed({ version: "2.1.0" }) });

      expect(pill()).toHaveTextContent(/^v2\.1\.0$/);
    });

    it("does not show a newer version that is for another Freelens", () => {
      const forFreelens3 = { version: "3.0.0", freelens: "^3.0.0", sha256, provenance: false };

      renderCard({ entry: { ...entry, latestVersion: forFreelens3 }, installed: installed({ version: "2.1.0" }) });

      expect(pill()).toHaveTextContent(/^v2\.1\.0$/);
    });
  });

  describe("an update or a reinstall", () => {
    const spinner = () => screen.getByRole("button", { name: /^(Update|Reinstall)$/ }).querySelector(".Spinner");

    it("spins while it runs", () => {
      renderCard({ entry, installed: installed({ version: "2.0.0" }), isUpdating: true });

      expect(screen.getByRole("button", { name: "Update" })).toBeDisabled();
      expect(spinner()).toBeInTheDocument();
    });

    it("does not spin while the installer asks whether to go on", () => {
      renderCard({ entry, installed: installed({ version: "2.0.0" }), isUpdating: true, isAwaitingConfirmation: true });

      expect(screen.getByRole("button", { name: "Update" })).toBeDisabled();
      expect(spinner()).not.toBeInTheDocument();
    });

    it("is announced as Reinstall while it installs the same version again", () => {
      renderCard({ entry, installed: installed({ version: "2.1.0" }), isUpdating: true, isReinstalling: true });

      expect(screen.getByRole("button", { name: "Reinstall" })).toBeDisabled();
      expect(spinner()).toBeInTheDocument();
    });

    it("is announced as Reinstall while the installer asks whether to go on", () => {
      renderCard({
        entry,
        installed: installed({ version: "2.1.0" }),
        isUpdating: true,
        isReinstalling: true,
        isAwaitingConfirmation: true,
      });

      expect(screen.getByRole("button", { name: "Reinstall" })).toBeDisabled();
      expect(spinner()).not.toBeInTheDocument();
    });
  });

  describe("an entry whose newest version is for another Freelens", () => {
    const forFreelens3 = { version: "3.0.0", freelens: "^3.0.0", sha256, provenance: false };

    const hoverReason = async (button: HTMLElement) => {
      fireEvent.mouseEnter(button.parentElement as HTMLElement);

      return screen.findByText("Version 3.0.0 is available for Freelens ^3.0.0");
    };

    it("cannot be installed, and says for which Freelens it is", async () => {
      renderCard({ entry: { ...entry, version: undefined, latestVersion: forFreelens3 } });

      const install = screen.getByRole("button", { name: "Install" });

      expect(install).toBeDisabled();
      expect(await hoverReason(install)).toBeInTheDocument();
      expect(screen.getByText("v3.0.0")).toBeInTheDocument();
    });

    it("cannot be installed from the menu either", () => {
      renderCard({ entry: { ...entry, version: undefined, latestVersion: forFreelens3 } });

      fireEvent.click(screen.getByTestId("icon-for-extension-card-menu"));

      expect(screen.getByText("Install", { selector: ".title" })).toHaveAttribute("aria-disabled", "true");
    });

    it("cannot be updated to it, and says for which Freelens it is", async () => {
      renderCard({ entry: { ...entry, latestVersion: forFreelens3 }, installed: installed({ version: "2.1.0" }) });

      const update = screen.getByRole("button", { name: "Update" });

      expect(update).toBeDisabled();
      expect(await hoverReason(update)).toBeInTheDocument();
    });

    it("is updated to the newest version for this Freelens when there is a newer one", () => {
      const onUpdate = vi.fn();

      renderCard({
        entry: { ...entry, latestVersion: forFreelens3 },
        installed: installed({ version: "2.0.0" }),
        onUpdate,
      });

      fireEvent.click(screen.getByRole("button", { name: "Update" }));

      expect(onUpdate).toHaveBeenCalledTimes(1);
    });

    it("lists the newest version with the range it needs", () => {
      renderCard({ entry: { ...entry, latestVersion: forFreelens3 }, installed: installed({ version: "2.1.0" }) });

      expect(screen.getByTestId("extension-details")).toHaveTextContent("3.0.0");
      expect(screen.getByTestId("extension-details")).toHaveTextContent("^3.0.0");
    });
  });

  it("can disable an incompatible extension that is enabled", () => {
    renderCard({ installed: { ...installed(), isEnabled: true, isCompatible: false } });

    expect(screen.getByTestId("extension-toggle-button")).toBeEnabled();
  });
});
