/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import React from "react";
import styles from "./extension-version-pill.module.scss";

export interface ExtensionVersionPillProps {
  version: string;
  /** The version that Update installs, when the marketplace offers a newer one. */
  updateVersion?: string;
}

export const ExtensionVersionPill: React.FC<ExtensionVersionPillProps> = ({ version, updateVersion }) => (
  <span
    className={styles.pill}
    title={updateVersion && `Update installs v${updateVersion}`}
    data-testid="extension-version-pill"
  >
    v{version}
    {updateVersion && ` → v${updateVersion}`}
  </span>
);
