/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { describe, expect, it, vi } from "vitest";
import extensionApiVersionInjectable from "../../../../common/vars/extension-api-version.injectable";
import verifyMarketplaceListInjectable from "../../../../features/extensions/marketplace-signature/renderer/verify-marketplace-list.injectable";
import { defaultMarketplaceIndexUrl } from "../../../../features/user-preferences/common/preferences-helpers";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import downloadJsonViaChannelInjectable from "../../../fetch/download-json-via-channel-copy.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import marketplaceDownloadErrorInjectable from "./marketplace-download-error.injectable";
import requestMarketplaceExtensionsInjectable from "./request-marketplace-extensions.injectable";

import type { Mock } from "vitest";

import type { MarketplaceListSignature } from "../../../../features/extensions/marketplace-signature/common/marketplace-list-signature";
import type { DownloadJsonViaChannel } from "../../../fetch/download-json-via-channel-copy.injectable";

const signed: MarketplaceListSignature = { isSigned: true };

const setUp = (
  downloadJson: () => Promise<unknown>,
  verifyMarketplaceList: Mock<(list: unknown) => Promise<MarketplaceListSignature>> = vi.fn(async () => signed),
) => {
  const di = getDiForUnitTesting();

  di.unoverride(requestMarketplaceExtensionsInjectable);
  di.permitSideEffects(requestMarketplaceExtensionsInjectable);
  di.override(downloadJsonViaChannelInjectable, () => downloadJson as DownloadJsonViaChannel);
  di.override(extensionApiVersionInjectable, () => "2.1.0");
  di.override(verifyMarketplaceListInjectable, () => verifyMarketplaceList);

  return {
    request: di.inject(requestMarketplaceExtensionsInjectable),
    downloadError: di.inject(marketplaceDownloadErrorInjectable),
    preferences: di.inject(userPreferencesStateInjectable),
  };
};

const requestWith = (downloadJson: () => Promise<unknown>) => setUp(downloadJson).request();

const sha256 = "a6031c00b344537f1c7a053750e0897a2ffee5a97de7b6e54a5067922b736494";

const list = {
  apiVersion: "freelens.app/v1",
  kind: "MarketplaceExtensionList",
  items: [
    {
      apiVersion: "freelens.app/v1",
      kind: "MarketplaceExtension",
      metadata: { name: "fluxcd" },
      spec: {
        displayName: "FluxCD",
        summary: "Integrates FluxCD support.",
        tier: "official",
        package: "@freelensapp/fluxcd-extension",
        repository: "https://github.com/freelensapp/freelens-fluxcd-extension",
        versions: [{ version: "6.2.0", freelens: "^2.0.0", sha256, provenance: true }],
      },
    },
  ],
};

describe("request-marketplace-extensions", () => {
  it("reads the entries of the list for the running Freelens", async () => {
    const extensions = await requestWith(async () => ({
      callWasSuccessful: true,
      response: {
        apiVersion: "freelens.app/v1",
        kind: "MarketplaceExtensionList",
        items: [
          {
            apiVersion: "freelens.app/v1",
            kind: "MarketplaceExtension",
            metadata: { name: "fluxcd" },
            spec: {
              displayName: "FluxCD",
              summary: "Integrates FluxCD support.",
              tier: "official",
              package: "@freelensapp/fluxcd-extension",
              versions: [{ version: "6.2.0", freelens: "^2.0.0", sha256 }],
            },
          },
        ],
      },
    }));

    expect(extensions).toEqual([
      expect.objectContaining({
        id: "fluxcd",
        packageName: "@freelensapp/fluxcd-extension",
        version: { version: "6.2.0", freelens: "^2.0.0", sha256, provenance: false },
      }),
    ]);
  });

  it("has no entries when the list cannot be downloaded, and says why", async () => {
    const { request, downloadError } = setUp(async () => ({ callWasSuccessful: false, error: "offline" }));

    expect(await request()).toEqual([]);
    expect(downloadError.get()).toBe("offline");
  });

  it("keeps the list of the last download when a refresh fails, and forgets the error once one succeeds", async () => {
    const responses = [
      { callWasSuccessful: true, response: list },
      { callWasSuccessful: false, error: "offline" },
      { callWasSuccessful: true, response: list },
    ];
    const { request, downloadError } = setUp(async () => responses.shift());

    expect(await request()).toHaveLength(1);
    expect(downloadError.get()).toBeUndefined();

    expect(await request()).toHaveLength(1);
    expect(downloadError.get()).toBe("offline");

    await request();
    expect(downloadError.get()).toBeUndefined();
  });

  it("has no entries when the download is not a list of this version", async () => {
    const extensions = await requestWith(async () => ({
      callWasSuccessful: true,
      response: { meta: { version: 0 }, extensions: [] },
    }));

    expect(extensions).toEqual([]);
  });

  it("downloads the default index when no other is set", async () => {
    const downloadJson = vi.fn(async () => ({ callWasSuccessful: true, response: list }));
    const { request } = setUp(downloadJson);

    await request();

    expect(downloadJson).toHaveBeenCalledWith(defaultMarketplaceIndexUrl, expect.anything());
  });

  it("downloads the index of the preference, and resolves the icons against it", async () => {
    const downloadJson = vi.fn(async () => ({
      callWasSuccessful: true,
      response: {
        ...list,
        items: [{ ...list.items[0], spec: { ...list.items[0].spec, icon: "icon.png" } }],
      },
    }));
    const { request, preferences } = setUp(downloadJson);

    runInAction(() => (preferences.marketplaceIndexUrl = "https://mirror.example.com/marketplace/extensions.json"));

    const extensions = await request();

    expect(downloadJson).toHaveBeenCalledWith(
      "https://mirror.example.com/marketplace/extensions.json",
      expect.anything(),
    );
    expect(extensions[0].iconUrl).toBe("https://mirror.example.com/marketplace/extensions/fluxcd/icon.png");
  });

  it("does not keep the list of another index when the download of a new one fails", async () => {
    const responses = [
      { callWasSuccessful: true, response: list },
      { callWasSuccessful: false, error: "Not Found" },
    ];
    const { request, preferences, downloadError } = setUp(async () => responses.shift());

    expect(await request()).toHaveLength(1);

    runInAction(() => (preferences.marketplaceIndexUrl = "https://mirror.example.com/extensions.json"));

    expect(await request()).toEqual([]);
    expect(downloadError.get()).toBe("Not Found");
  });

  describe("the signature", () => {
    const signedList = { ...list, sigstoreBundle: { mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json" } };
    const provenanceOf = (extensions: { version?: { provenance: boolean } }[]) => extensions[0].version?.provenance;
    const notSigned = (reason: string): MarketplaceListSignature => ({ isSigned: false, reason });

    it("believes the provenance of the default index when it is signed", async () => {
      const verify = vi.fn(async () => signed);
      const { request } = setUp(async () => ({ callWasSuccessful: true, response: signedList }), verify);

      expect(provenanceOf(await request())).toBe(true);
      expect(verify).toHaveBeenCalledWith(signedList);
    });

    it("refuses the default index when its signature does not verify, and keeps the last list", async () => {
      const verdicts = [signed, notSigned("the signature is not about this list")];
      const { request, downloadError } = setUp(
        async () => ({ callWasSuccessful: true, response: signedList }),
        vi.fn(async () => verdicts.shift() as MarketplaceListSignature),
      );

      expect(await request()).toHaveLength(1);
      expect(await request()).toHaveLength(1);
      expect(downloadError.get()).toBe("the signature is not about this list");
    });

    it("refuses the default index that is not signed at all", async () => {
      const { request, downloadError } = setUp(
        async () => ({ callWasSuccessful: true, response: list }),
        vi.fn(async () => notSigned("the list is not signed")),
      );

      expect(await request()).toEqual([]);
      expect(downloadError.get()).toBe("the list is not signed");
    });

    it("takes an unsigned index of the preference without checking it, and does not believe its provenance", async () => {
      const verify = vi.fn(async () => signed);
      const { request, preferences } = setUp(async () => ({ callWasSuccessful: true, response: list }), verify);

      runInAction(() => (preferences.marketplaceIndexUrl = "https://mirror.example.com/extensions.json"));

      expect(provenanceOf(await request())).toBe(false);
      expect(verify).not.toHaveBeenCalled();
    });

    it("believes the provenance of an index of the preference that carries a valid signature", async () => {
      const { request, preferences } = setUp(async () => ({ callWasSuccessful: true, response: signedList }));

      runInAction(() => (preferences.marketplaceIndexUrl = "https://mirror.example.com/extensions.json"));

      expect(provenanceOf(await request())).toBe(true);
    });

    it("takes an index of the preference whose signature does not verify, without its provenance", async () => {
      const { request, preferences, downloadError } = setUp(
        async () => ({ callWasSuccessful: true, response: signedList }),
        vi.fn(async () => notSigned("the signature is not about this list")),
      );

      runInAction(() => (preferences.marketplaceIndexUrl = "https://mirror.example.com/extensions.json"));

      expect(provenanceOf(await request())).toBe(false);
      expect(downloadError.get()).toBeUndefined();
    });
  });
});
