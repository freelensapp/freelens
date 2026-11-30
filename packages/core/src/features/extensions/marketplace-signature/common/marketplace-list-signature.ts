/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";
import { isObject } from "@freelensapp/utilities";

/**
 * The workflow that signs the list of freelensapp/freelens-marketplace, on the
 * branch of the list. The list is believed only when it signed it.
 */
export const marketplaceListSignerIdentity =
  "https://github.com/freelensapp/freelens-marketplace/.github/workflows/build-extensions.yaml@refs/heads/v1";

export const githubActionsIssuer = "https://token.actions.githubusercontent.com";

export type MarketplaceListSignature = { isSigned: true } | { isSigned: false; reason: string };

export const verifyMarketplaceListChannel = getRequestChannel<unknown, MarketplaceListSignature>(
  "verify-marketplace-list",
);

/**
 * The text whose provenance `sigstoreBundle` attests: the list without it, as
 * the marketplace prints it. Taken from the parsed list, so that it does not
 * depend on how the file was formatted on its way.
 */
export const unsignedMarketplaceListText = (list: Record<string, unknown>) =>
  `${JSON.stringify({ apiVersion: list.apiVersion, kind: list.kind, items: list.items }, null, 2)}\n`;

export const sigstoreBundleOf = (list: unknown) =>
  isObject(list) && isObject(list.sigstoreBundle) ? list.sigstoreBundle : undefined;
