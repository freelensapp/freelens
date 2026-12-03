/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isObject } from "@freelensapp/utilities";
import * as verkit from "verkit";

import type {
  MarketplaceExtension,
  MarketplaceExtensionAuthor,
  MarketplaceExtensionTier,
  MarketplaceExtensionVersion,
} from "./marketplace-extensions.injectable";

const apiVersion = "freelens.app/v1";
const listKind = "MarketplaceExtensionList";
const entryKind = "MarketplaceExtension";

const dnsLabel = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const iconFileName = /^[A-Za-z0-9_-][A-Za-z0-9._-]*\.png$/;
const sha256 = /^[0-9a-f]{64}$/;
// Where an attestation of provenance is checked: the repository of the entry,
// and for a `url`, the release asset of a GitHub repository.
const githubRepository = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const githubReleaseAsset = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//;

export interface ParseMarketplaceExtensionListOptions {
  /**
   * The version of the running Freelens, without a prerelease, which the
   * `freelens` range of an item has to match.
   */
  freelensVersion: string;
  /**
   * Where the list was downloaded from: icons are resolved against it.
   */
  listUrl: string;
  /**
   * Whether the signature of the list verified. `provenance` of an unsigned
   * list says nothing, as anyone who serves the list could write it.
   */
  isSigned: boolean;
}

const isString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

const optionalString = (value: unknown): string | undefined => (isString(value) ? value : undefined);

const httpsUrl = (value: unknown): string | undefined => {
  if (!isString(value)) {
    return undefined;
  }

  try {
    return new URL(value).protocol === "https:" ? value : undefined;
  } catch {
    return undefined;
  }
};

const isTier = (value: unknown): value is MarketplaceExtensionTier => value === "official" || value === "community";

const toAuthor = (value: unknown): MarketplaceExtensionAuthor | undefined => {
  if (!isObject(value) || !isString(value.name)) {
    return undefined;
  }

  return {
    name: value.name,
    email: optionalString(value.email),
    url: httpsUrl(value.url),
  };
};

/**
 * An item that cannot be installed as the list describes it yields
 * `undefined`: one without `sha256` would be installed unverified, and one
 * whose `url` is not `https:` would be downloaded in the clear.
 */
const toVersion = (value: unknown, isProvenanceBelieved: boolean): MarketplaceExtensionVersion | undefined => {
  if (!isObject(value) || !isString(value.version) || !isString(value.freelens)) {
    return undefined;
  }

  if (!isString(value.sha256) || !sha256.test(value.sha256)) {
    return undefined;
  }

  const url = value.url === undefined ? undefined : httpsUrl(value.url);

  if (value.url !== undefined && !url) {
    return undefined;
  }

  const provenance =
    isProvenanceBelieved && value.provenance === true && (url === undefined || githubReleaseAsset.test(url));

  return {
    version: value.version,
    freelens: value.freelens,
    ...(url ? { url } : {}),
    sha256: value.sha256,
    provenance,
  };
};

const resolveIcon = (name: string, icon: unknown, listUrl: string): string | undefined => {
  if (!isString(icon) || !iconFileName.test(icon) || icon.includes("..")) {
    return undefined;
  }

  try {
    return new URL(`extensions/${name}/${icon}`, listUrl).href;
  } catch {
    return undefined;
  }
};

const toMarketplaceExtension = (
  value: unknown,
  { freelensVersion, listUrl, isSigned }: ParseMarketplaceExtensionListOptions,
): MarketplaceExtension | undefined => {
  if (!isObject(value) || value.apiVersion !== apiVersion || value.kind !== entryKind) {
    return undefined;
  }

  const { metadata, spec } = value;

  if (!isObject(metadata) || !isString(metadata.name) || !dnsLabel.test(metadata.name) || !isObject(spec)) {
    return undefined;
  }

  const { displayName, summary, tier, package: packageName, versions } = spec;

  if (!isString(displayName) || !isString(summary) || !isTier(tier) || !isString(packageName)) {
    return undefined;
  }

  // The list keeps the items newest first, so the first that matches is the newest.
  const isProvenanceBelieved = isSigned && isString(spec.repository) && githubRepository.test(spec.repository);
  const items = (Array.isArray(versions) ? versions : [])
    .map((item) => toVersion(item, isProvenanceBelieved))
    .filter((item): item is MarketplaceExtensionVersion => item !== undefined);
  const [latestVersion] = items;

  if (!latestVersion) {
    return undefined;
  }

  const version = items.find((item) => verkit.satisfies(freelensVersion, item.freelens));

  const authors = (Array.isArray(spec.authors) ? spec.authors : [])
    .map(toAuthor)
    .filter((author): author is MarketplaceExtensionAuthor => author !== undefined);

  return {
    id: metadata.name,
    packageName,
    displayName,
    summary,
    description: optionalString(spec.description),
    tier,
    version,
    latestVersion,
    homepage: httpsUrl(spec.homepage),
    repository: httpsUrl(spec.repository),
    license: optionalString(spec.license),
    iconUrl: resolveIcon(metadata.name, spec.icon, listUrl),
    authors,
  };
};

/**
 * The entries of a `MarketplaceExtensionList`, in the order of the list. An
 * entry that is malformed, or has no item that can be installed, is left out;
 * one whose items are all for another Freelens stays, without `version`.
 */
export const parseMarketplaceExtensionList = (
  response: unknown,
  options: ParseMarketplaceExtensionListOptions,
): MarketplaceExtension[] => {
  if (!isObject(response) || response.apiVersion !== apiVersion || response.kind !== listKind) {
    throw new Error(`not a ${listKind} of ${apiVersion}`);
  }

  if (!Array.isArray(response.items)) {
    throw new Error(`a ${listKind} without items`);
  }

  return response.items
    .map((item) => toMarketplaceExtension(item, options))
    .filter((extension): extension is MarketplaceExtension => extension !== undefined);
};
