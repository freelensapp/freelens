/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import extensionApiVersionInjectable from "../../../../common/vars/extension-api-version.injectable";
import { sigstoreBundleOf } from "../../../../features/extensions/marketplace-signature/common/marketplace-list-signature";
import verifyMarketplaceListInjectable from "../../../../features/extensions/marketplace-signature/renderer/verify-marketplace-list.injectable";
import { defaultMarketplaceIndexUrl } from "../../../../features/user-preferences/common/preferences-helpers";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import downloadJsonViaChannelInjectable from "../../../fetch/download-json-via-channel-copy.injectable";
import marketplaceDownloadErrorInjectable from "./marketplace-download-error.injectable";
import { parseMarketplaceExtensionList } from "./parse-marketplace-extension-list";

import type { MarketplaceExtension } from "./marketplace-extensions.injectable";

const requestMarketplaceExtensionsInjectable = getInjectable({
  id: "request-marketplace-extensions",

  instantiate: (di) => {
    const downloadJson = di.inject(downloadJsonViaChannelInjectable);
    const freelensVersion = di.inject(extensionApiVersionInjectable);
    const logger = di.inject(loggerInjectionToken);
    const downloadError = di.inject(marketplaceDownloadErrorInjectable);
    const preferences = di.inject(userPreferencesStateInjectable);
    const verifyMarketplaceList = di.inject(verifyMarketplaceListInjectable);
    // A refresh that fails keeps the list of the last download that succeeded,
    // as long as it came from the same index.
    let lastList: MarketplaceExtension[] = [];
    let lastListUrl: string | undefined;

    const fail = (message: string) => {
      logger.warn(`Failed to download the marketplace: ${message}`);
      runInAction(() => downloadError.set(message));

      return lastList;
    };

    return async (): Promise<MarketplaceExtension[]> => {
      // Read before the first `await`, so that the `asyncComputed` around this
      // observes the preference and downloads again when it changes.
      const listUrl = preferences.marketplaceIndexUrl || defaultMarketplaceIndexUrl;

      if (listUrl !== lastListUrl) {
        lastList = [];
        lastListUrl = listUrl;
      }

      const result = await downloadJson(listUrl, {
        timeout: 10_000,
      });

      // The preference changed while this download ran; the request for the
      // new index owns the list and the error now.
      if (listUrl !== lastListUrl) {
        return [];
      }

      if (!result.callWasSuccessful) {
        return fail(String(result.error));
      }

      // The list of Freelens has to be signed. Another one, set in the
      // preferences, is taken as it is, but its provenance is believed only
      // when it carries the signature of the list of Freelens, as a mirror does.
      const isDefault = listUrl === defaultMarketplaceIndexUrl;
      const signature =
        isDefault || sigstoreBundleOf(result.response)
          ? await verifyMarketplaceList(result.response)
          : ({ isSigned: false, reason: "the list is not signed" } as const);

      if (listUrl !== lastListUrl) {
        return [];
      }

      if (isDefault && !signature.isSigned) {
        return fail(signature.reason);
      }

      try {
        lastList = parseMarketplaceExtensionList(result.response, {
          freelensVersion,
          listUrl,
          isSigned: signature.isSigned,
        });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }

      runInAction(() => downloadError.set(undefined));

      return lastList;
    };
  },

  causesSideEffects: true,
});

export default requestMarketplaceExtensionsInjectable;
