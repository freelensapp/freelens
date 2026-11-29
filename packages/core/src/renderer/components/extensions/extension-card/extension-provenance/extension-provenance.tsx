/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import React from "react";
import styles from "./extension-provenance.module.scss";

import type { ExtensionProvenance as Provenance } from "../use-extension-card.hook";

export interface ExtensionProvenanceProps {
  provenance: Provenance;
  /** Whether it is about the installed build, or about the version the marketplace offers. */
  isInstalled: boolean;
  /** Where a development install was loaded from. */
  absolutePath?: string;
}

const iconOf: Record<Provenance, string> = {
  attested: "verified",
  verified: "verified",
  unverified: "gpp_maybe",
  development: "folder",
};

const tooltipOf = ({ provenance, isInstalled, absolutePath }: ExtensionProvenanceProps) => {
  switch (provenance) {
    case "attested":
      return isInstalled
        ? "Verified with provenance: its checksum was checked when it was installed, and its build is attested for its repository"
        : "Verified with provenance: it is installed only with the checksum of the marketplace, and its build is attested for its repository";
    case "verified":
      return isInstalled
        ? "Verified: its checksum was checked when it was installed"
        : "Verified: it is installed only with the checksum of the marketplace";
    case "unverified":
      return "Unverified: no checksum was available when it was installed";
    case "development":
      return `Development: loaded from ${absolutePath}`;
  }
};

/**
 * How the build got here, as an icon with its meaning in the tooltip: green when its checksum was
 * checked and its build provenance attested, yellow when only its checksum was, red when there was
 * no checksum, and neutral for a directory loaded in development, which has no checksum to verify.
 */
export const ExtensionProvenance: React.FC<ExtensionProvenanceProps> = (props) => (
  <Icon
    material={iconOf[props.provenance]}
    small
    className={styles[props.provenance]}
    tooltip={tooltipOf(props)}
    data-testid="extension-provenance"
    data-provenance={props.provenance}
  />
);
