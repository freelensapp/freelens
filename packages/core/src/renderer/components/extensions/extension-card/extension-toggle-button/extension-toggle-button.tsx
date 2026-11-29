/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import React from "react";
import styles from "../extension-action-button/extension-action-button.module.scss";

export interface ExtensionToggleButtonProps {
  isEnabled: boolean;
  /**
   * An extension that does not match the running Freelens cannot be enabled,
   * and the host disables one that was.
   */
  isCompatible: boolean;
  isBusy: boolean;
  onEnable: () => void;
  onDisable: () => void;
}

export const ExtensionToggleButton: React.FC<ExtensionToggleButtonProps> = ({
  isEnabled,
  isCompatible,
  isBusy,
  onEnable,
  onDisable,
}) => (
  <Button
    primary={!isEnabled}
    onClick={isEnabled ? onDisable : onEnable}
    disabled={isBusy || !isCompatible}
    tooltip={isCompatible ? undefined : "Not compatible with this version of Freelens"}
    className={styles.button}
    data-testid="extension-toggle-button"
  >
    {isEnabled ? "Disable" : "Enable"}
  </Button>
);
