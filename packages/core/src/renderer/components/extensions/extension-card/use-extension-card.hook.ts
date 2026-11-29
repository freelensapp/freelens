/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import * as verkit from "verkit";
import { describeLoadFailures, getExtensionStatus } from "../extension-status";

import type { InstalledExtension } from "../../../../extensions/installed-extension";
import type { InstalledExtensionSource } from "../../../../features/extensions/installer/common/installed-extensions";
import type { ExtensionStatus } from "../extension-status";
import type {
  MarketplaceExtensionAuthor,
  MarketplaceExtensionTier,
  MarketplaceExtensionVersion,
} from "../marketplace-extensions/marketplace-extensions.injectable";
import type { ExtensionActionState } from "./extension-action-button/extension-action-button";
import type { ExtensionCardProps } from "./extension-card";

/**
 * How the installed build got here, or how the offered one would. A managed copy is told apart by
 * whether its checksum was verified, and whether the signed list of the marketplace attested where
 * it was built; a development install has no checksum to verify.
 */
export type ExtensionProvenance = "development" | "attested" | "verified" | "unverified";

const provenanceOf = ({ isManaged, isVerified }: InstalledExtension, isAttested: boolean): ExtensionProvenance => {
  if (!isManaged) return "development";
  if (!isVerified) return "unverified";

  return isAttested ? "attested" : "verified";
};

/**
 * As long as the `summary` of a marketplace entry may be.
 */
const summaryLength = 160;

/**
 * The summary of an extension that is not in the marketplace: the description
 * of its `package.json`, on one line and cut to the length of a summary.
 */
const summaryOf = (description: string | undefined): string => {
  const text = (description ?? "").replace(/\s+/g, " ").trim();

  if (!text) return "No description available";

  return text.length > summaryLength ? `${text.slice(0, summaryLength - 1).trimEnd()}…` : text;
};

const httpsUrl = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;

  try {
    return new URL(value).protocol === "https:" ? value : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The `repository` of a `package.json`, a URL or an object with one, as a page
 * to open: `git+https://host/owner/repo.git` is `https://host/owner/repo`. A
 * shorthand such as `github:owner/repo` is left out.
 */
const repositoryUrlOf = (repository: unknown): string | undefined => {
  const url =
    typeof repository === "object" && repository !== null && "url" in repository ? repository.url : repository;

  return typeof url === "string" ? httpsUrl(url.replace(/^git\+/, "").replace(/\.git$/, "")) : undefined;
};

/**
 * A version and the range of Freelens it needs.
 */
export interface ExtensionCardVersion {
  version: string;
  freelens: string;
  /** Whether it is the installed version, or the one the marketplace offers. */
  source: "installed" | "marketplace";
}

/**
 * Where the extension is installed from: the package of the registry, the URL
 * of the tarball, or the file or directory on this machine.
 */
export interface ExtensionCardSource {
  label: "Package" | "URL" | "File" | "Directory";
  value: string;
}

const describeSource = (source: InstalledExtensionSource): ExtensionCardSource => {
  switch (source.kind) {
    case "registry":
      return { label: "Package", value: `${source.name}@${source.version}` };
    case "url":
      return { label: "URL", value: source.url };
    case "file":
      return { label: "File", value: source.path };
    case "directory":
      return { label: "Directory", value: source.path };
  }
};

export interface ExtensionCardDetails {
  /**
   * What an installed extension was installed from, as recorded at the install,
   * or what the marketplace installs it from.
   */
  source: ExtensionCardSource | undefined;
  /** The description of a marketplace entry, in Markdown, when it has one. */
  markdown: string | undefined;
  /**
   * The description of an extension that is not in the marketplace, as plain
   * text, when the summary on the card does not show all of it.
   */
  text: string | undefined;
  homepage: string | undefined;
  repository: string | undefined;
  versions: ExtensionCardVersion[];
}

const fullDescriptionOf = (description: string | undefined): string | undefined => {
  const text = description?.trim();

  return text && text !== summaryOf(text) ? text : undefined;
};

/**
 * What a disabled action would have installed, for its tooltip.
 */
const availableFor = ({ version, freelens }: MarketplaceExtensionVersion) =>
  `Version ${version} is available for Freelens ${freelens}`;

interface Cta {
  state: ExtensionActionState;
  /**
   * Set when the action cannot be taken because the version it would install
   * is for another Freelens.
   */
  unavailableReason?: string;
  /** The action waits for the confirmation of the installer, and runs only once it is answered. */
  isPending?: boolean;
}

const deriveCta = ({
  entry,
  installed,
  isInstalling,
  isUpdating,
  isReinstalling,
  isUpdateConfirmed,
  isUninstalling,
}: ExtensionCardProps): Cta => {
  if (isUpdating) {
    return isUpdateConfirmed
      ? { state: isReinstalling ? "reinstalling" : "updating" }
      : { state: isReinstalling ? "reinstall" : "update", isPending: true };
  }

  if (entry && installed) {
    if (entry.version && verkit.isGreaterThan(entry.version.version, installed.manifest.version)) {
      return { state: isInstalling ? "updating" : "update" };
    }

    if (
      !isInstalling &&
      !isUninstalling &&
      verkit.isGreaterThan(entry.latestVersion.version, installed.manifest.version)
    ) {
      return { state: "update", unavailableReason: availableFor(entry.latestVersion) };
    }
  }

  if (isInstalling) return { state: "installing" };
  if (isUninstalling) return { state: "uninstalling" };
  if (installed) return { state: "uninstall" };

  return {
    state: "install",
    unavailableReason: entry?.version ? undefined : entry && availableFor(entry.latestVersion),
  };
};

const deriveCtaHandler = (props: ExtensionCardProps, ctaState: ExtensionActionState): (() => void) => {
  if (ctaState === "update" || ctaState === "updating") return props.onUpdate;
  if (ctaState === "reinstall" || ctaState === "reinstalling") return props.onReinstall;

  return props.installed ? props.onUninstall : props.onInstall;
};

export interface UseExtensionCardResult {
  /**
   * The name of the package.
   */
  name: string;
  /**
   * The name of the marketplace entry, shown instead of the package name.
   */
  displayName: string | undefined;
  /**
   * The installed version, or the one the marketplace offers.
   */
  version: string;
  /** The version that Update installs, when the marketplace offers a newer one for this Freelens. */
  updateVersion: string | undefined;
  description: string;
  /**
   * The tier of the marketplace entry; an extension that is not in the
   * marketplace has none.
   */
  tier: MarketplaceExtensionTier | undefined;
  authors: MarketplaceExtensionAuthor[];
  license: string | undefined;
  iconUrl: string | undefined;
  /**
   * Where the title links to: the homepage of the entry, or its repository.
   */
  link: string | undefined;
  status: ExtensionStatus | undefined;
  /**
   * Where and why the extension failed to load.
   */
  statusDescription: string | undefined;
  provenance: ExtensionProvenance | undefined;
  /**
   * An installed extension that does not run dims its icon and its texts.
   */
  isDimmed: boolean;
  details: ExtensionCardDetails;
  ctaState: ExtensionActionState;
  /**
   * Why the action button is disabled, when the version it would install is
   * for another Freelens.
   */
  ctaUnavailableReason: string | undefined;
  /** The action button is disabled while the action waits for the confirmation of the installer. */
  ctaIsPending: boolean;
  ctaHandler: () => void;
  testId: string;
}

export const useExtensionCard = (props: ExtensionCardProps): UseExtensionCardResult => {
  const { entry, installed, installedSource, isInstalledAttested = false, loadFailures = [] } = props;
  const manifest = installed?.manifest;
  const {
    state: ctaState,
    unavailableReason: ctaUnavailableReason,
    isPending: ctaIsPending = false,
  } = deriveCta(props);
  // What the marketplace installs: the newest version for this Freelens, or, when there is none,
  // the newest version, which cannot be installed.
  const offered = entry ? (entry.version ?? entry.latestVersion) : undefined;
  const status = installed ? getExtensionStatus(installed, loadFailures) : undefined;
  // The fields of the `package.json` that the manifest does not type.
  const packageJson = (manifest ?? {}) as { homepage?: unknown; repository?: unknown };
  const versions: ExtensionCardVersion[] = [
    ...(manifest
      ? [{ version: manifest.version, freelens: manifest.engines.freelens, source: "installed" as const }]
      : []),
    ...[entry?.version, entry?.latestVersion]
      .filter((item, index, items): item is MarketplaceExtensionVersion =>
        Boolean(
          item &&
            item.version !== manifest?.version &&
            items.findIndex((other) => other?.version === item.version) === index,
        ),
      )
      .map(({ version, freelens }) => ({ version, freelens, source: "marketplace" as const })),
  ];

  return {
    name: entry?.packageName ?? manifest?.name ?? "",
    displayName: entry?.displayName,
    version: manifest?.version ?? offered?.version ?? "",
    updateVersion:
      manifest && entry?.version && verkit.isGreaterThan(entry.version.version, manifest.version)
        ? entry.version.version
        : undefined,
    // An installed extension that is in the marketplace takes its texts from the entry, any
    // other from its `package.json`.
    description: entry?.summary ?? summaryOf(manifest?.description),
    tier: entry?.tier,
    authors: entry?.authors ?? [],
    license: entry?.license,
    iconUrl: entry?.iconUrl,
    link: entry?.homepage ?? entry?.repository,
    status,
    statusDescription: status === "Failed to load" ? describeLoadFailures(loadFailures) : undefined,
    // Every version of the marketplace has a checksum, and one with provenance is attested too.
    provenance: installed
      ? provenanceOf(installed, isInstalledAttested)
      : offered && (offered.provenance ? "attested" : "verified"),
    details: {
      source: installed
        ? installedSource
          ? describeSource(installedSource)
          : // A build adopted from disk without a record: what it was installed from is not known.
            { label: "Package", value: `${installed.manifest.name}@${installed.manifest.version}` }
        : entry &&
          offered &&
          (offered.url
            ? { label: "URL", value: offered.url }
            : { label: "Package", value: `${entry.packageName}@${offered.version}` }),
      // The summary is on the card already, so the details show a description only when it says
      // more: the one of the entry, or the one of the package.json that the summary cut.
      markdown: entry?.description,
      text: entry ? undefined : fullDescriptionOf(manifest?.description),
      homepage: entry ? entry.homepage : httpsUrl(packageJson.homepage),
      repository: entry ? entry.repository : repositoryUrlOf(packageJson.repository),
      versions,
    },
    isDimmed: status === "Disabled" || status === "Incompatible",
    ctaState,
    ctaUnavailableReason,
    ctaIsPending,
    ctaHandler: deriveCtaHandler(props, ctaState),
    testId: installed ? "installed-extension-card" : "marketplace-extension-card",
  };
};
