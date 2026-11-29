/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { describe, expect, it, vi } from "vitest";
import extensionApiVersionInjectable from "../../../../common/vars/extension-api-version.injectable";
import { defaultMarketplaceIndexUrl } from "../../../../features/user-preferences/common/preferences-helpers";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import downloadJsonViaChannelInjectable from "../../../fetch/download-json-via-channel-copy.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import marketplaceDownloadErrorInjectable from "./marketplace-download-error.injectable";
import requestMarketplaceExtensionsInjectable from "./request-marketplace-extensions.injectable";

import type { DownloadJsonViaChannel } from "../../../fetch/download-json-via-channel-copy.injectable";

const setUp = (downloadJson: () => Promise<unknown>) => {
  const di = getDiForUnitTesting();

  di.unoverride(requestMarketplaceExtensionsInjectable);
  di.permitSideEffects(requestMarketplaceExtensionsInjectable);
  di.override(downloadJsonViaChannelInjectable, () => downloadJson as DownloadJsonViaChannel);
  di.override(extensionApiVersionInjectable, () => "2.1.0");

  return {
    request: di.inject(requestMarketplaceExtensionsInjectable),
    downloadError: di.inject(marketplaceDownloadErrorInjectable),
    preferences: di.inject(userPreferencesStateInjectable),
  };
};

const requestWith = (downloadJson: () => Promise<unknown>) => setUp(downloadJson).request();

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
        versions: [{ version: "6.2.0", freelens: "^2.0.0" }],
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
              versions: [{ version: "6.2.0", freelens: "^2.0.0" }],
            },
          },
        ],
      },
    }));

    expect(extensions).toEqual([
      expect.objectContaining({
        id: "fluxcd",
        packageName: "@freelensapp/fluxcd-extension",
        version: { version: "6.2.0", freelens: "^2.0.0" },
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
});
