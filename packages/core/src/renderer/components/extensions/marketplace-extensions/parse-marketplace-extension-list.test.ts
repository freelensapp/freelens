/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { parseMarketplaceExtensionList } from "./parse-marketplace-extension-list";

const listUrl = "https://raw.githubusercontent.com/freelensapp/freelens-marketplace/refs/heads/v1/extensions.json";

const sha256 = "a6031c00b344537f1c7a053750e0897a2ffee5a97de7b6e54a5067922b736494";
const releaseUrl = "https://github.com/jane-doe/freelens-my-extension/releases/download/v1.0.0/my-extension-1.0.0.tgz";

const entry = (name: string, spec: Record<string, unknown> = {}) => ({
  apiVersion: "freelens.app/v1",
  kind: "MarketplaceExtension",
  metadata: { name },
  spec: {
    displayName: "My Extension",
    summary: "Does one thing.",
    tier: "community",
    package: "@jane-doe/my-extension",
    repository: "https://github.com/jane-doe/freelens-my-extension",
    versions: [{ version: "1.0.0", freelens: "^2.0.0", sha256 }],
    ...spec,
  },
});

const list = (...items: unknown[]) => ({
  apiVersion: "freelens.app/v1",
  kind: "MarketplaceExtensionList",
  items,
});

const parse = (response: unknown, freelensVersion = "2.1.0", isSigned = true) =>
  parseMarketplaceExtensionList(response, { freelensVersion, listUrl, isSigned });

describe("parseMarketplaceExtensionList", () => {
  it("reads every field of an entry", () => {
    const [extension] = parse(
      list(
        entry("my-extension", {
          description: "Markdown for the details.",
          tier: "official",
          homepage: "https://example.com/my-extension",
          repository: "https://github.com/jane-doe/freelens-my-extension",
          license: "MIT",
          icon: "icon.png",
          authors: [{ name: "Jane Doe", email: "jane@example.com", url: "https://github.com/jane-doe" }],
        }),
      ),
    );

    expect(extension).toEqual({
      id: "my-extension",
      packageName: "@jane-doe/my-extension",
      displayName: "My Extension",
      summary: "Does one thing.",
      description: "Markdown for the details.",
      tier: "official",
      version: { version: "1.0.0", freelens: "^2.0.0", sha256, provenance: false },
      latestVersion: { version: "1.0.0", freelens: "^2.0.0", sha256, provenance: false },
      homepage: "https://example.com/my-extension",
      repository: "https://github.com/jane-doe/freelens-my-extension",
      license: "MIT",
      iconUrl:
        "https://raw.githubusercontent.com/freelensapp/freelens-marketplace/refs/heads/v1/extensions/my-extension/icon.png",
      authors: [{ name: "Jane Doe", email: "jane@example.com", url: "https://github.com/jane-doe" }],
    });
  });

  it("keeps the order of the list", () => {
    const names = parse(list(entry("b"), entry("a"), entry("c"))).map(({ id }) => id);

    expect(names).toEqual(["b", "a", "c"]);
  });

  it("offers the newest version whose range matches the running Freelens", () => {
    const versions = [
      { version: "7.0.0", freelens: "^3.0.0", sha256 },
      { version: "6.2.0", freelens: "^2.1.0", sha256 },
      { version: "6.0.0", freelens: "^2.0.0", sha256 },
    ];

    expect(parse(list(entry("a", { versions })), "2.1.0")[0].version?.version).toBe("6.2.0");
    expect(parse(list(entry("a", { versions })), "2.0.3")[0].version?.version).toBe("6.0.0");
    expect(parse(list(entry("a", { versions })), "3.0.0")[0].version?.version).toBe("7.0.0");
  });

  it("knows the newest version, whichever Freelens it is for", () => {
    const versions = [
      { version: "7.0.0", freelens: "^3.0.0", sha256 },
      { version: "6.2.0", freelens: "^2.1.0", sha256 },
    ];

    expect(parse(list(entry("a", { versions })), "2.1.0")[0].latestVersion).toEqual({
      ...versions[0],
      provenance: false,
    });
  });

  it("keeps an entry with no version for the running Freelens, with nothing to install", () => {
    const [extension] = parse(list(entry("a", { versions: [{ version: "7.0.0", freelens: "^3.0.0", sha256 }] })));

    expect(extension.version).toBeUndefined();
    expect(extension.latestVersion).toEqual({ version: "7.0.0", freelens: "^3.0.0", sha256, provenance: false });
  });

  it("installs a version with url from the tarball, with its sha256", () => {
    const item = { version: "1.0.0", freelens: "^2.0.0", url: releaseUrl, sha256 };

    expect(parse(list(entry("a", { versions: [item] })))[0].version).toEqual({ ...item, provenance: false });
  });

  it.each([
    ["no sha256", { version: "1.1.0", freelens: "^2.0.0" }],
    ["a sha256 that is not hex", { version: "1.1.0", freelens: "^2.0.0", sha256: "sha256-abc=" }],
    ["a sha256 in uppercase", { version: "1.1.0", freelens: "^2.0.0", sha256: sha256.toUpperCase() }],
    ["a url that is not https", { version: "1.1.0", freelens: "^2.0.0", url: "http://example.com/a.tgz", sha256 }],
  ])("skips a version with %s, which would install unverified", (_, item) => {
    const versions = [item, { version: "1.0.0", freelens: "^2.0.0", sha256 }];

    expect(parse(list(entry("a", { versions })))[0].version?.version).toBe("1.0.0");
  });

  describe("provenance", () => {
    const provenanceOf = (item: Record<string, unknown>, spec: Record<string, unknown> = {}, isSigned = true) =>
      parse(
        list(entry("a", { versions: [{ version: "1.0.0", freelens: "^2.0.0", sha256, ...item }], ...spec })),
        "2.1.0",
        isSigned,
      )[0].version?.provenance;

    it("is believed of a version from npm in a signed list", () => {
      expect(provenanceOf({ provenance: true })).toBe(true);
    });

    it("is believed of a GitHub release in a signed list", () => {
      expect(provenanceOf({ url: releaseUrl, provenance: true })).toBe(true);
    });

    it("is not believed of an unsigned list", () => {
      expect(provenanceOf({ provenance: true }, {}, false)).toBe(false);
    });

    it("is not believed of a url that is not a GitHub release", () => {
      expect(provenanceOf({ url: "https://example.com/a.tgz", provenance: true })).toBe(false);
    });

    it("is not believed without a repository on GitHub", () => {
      expect(provenanceOf({ provenance: true }, { repository: "https://gitlab.com/jane-doe/my-extension" })).toBe(
        false,
      );
    });

    it("is false when the version does not claim it", () => {
      expect(provenanceOf({})).toBe(false);
    });
  });

  it.each(["../icon.png", "sub/icon.png", "icon.svg", "..png"])("has no icon for the file name %s", (icon) => {
    expect(parse(list(entry("a", { icon })))[0].iconUrl).toBeUndefined();
  });

  it("drops links that are not https", () => {
    const [extension] = parse(
      list(
        entry("a", {
          homepage: "javascript:alert(1)",
          repository: "http://example.com",
          authors: [{ name: "Jane Doe", url: "file:///etc/passwd" }],
        }),
      ),
    );

    expect(extension.homepage).toBeUndefined();
    expect(extension.repository).toBeUndefined();
    expect(extension.authors).toEqual([{ name: "Jane Doe", email: undefined, url: undefined }]);
  });

  it.each([
    ["a wrong kind", { ...entry("a"), kind: "Theme" }],
    ["a name that is not a DNS label", entry("A_B")],
    ["no package", entry("a", { package: undefined })],
    ["an unknown tier", entry("a", { tier: "verified" })],
    ["no summary", entry("a", { summary: "" })],
  ])("leaves out an entry with %s", (_, item) => {
    expect(parse(list(item, entry("b"))).map(({ id }) => id)).toEqual(["b"]);
  });

  it("throws on anything but a list of freelens.app/v1", () => {
    expect(() => parse({ meta: { version: 0 }, extensions: [] })).toThrow(/MarketplaceExtensionList/);
    expect(() => parse({ ...list(), apiVersion: "freelens.app/v2" })).toThrow(/MarketplaceExtensionList/);
    expect(() => parse({ ...list(), items: undefined })).toThrow(/without items/);
  });
});
