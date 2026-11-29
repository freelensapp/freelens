/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import React from "react";
import { ButtonWithReason } from "../extension-action-button/extension-action-button";
import styles from "../extension-action-button/extension-action-button.module.scss";

export interface ExtensionToggleButtonProps {
  isEnabled: boolean;
  /**
   * An extension that does not match the running Freelens cannot be enabled.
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
}) => {
  // Only enabling is refused: one that runs anyway can still be disabled.
  const reason = isEnabled || isCompatible ? undefined : "Not compatible with this version of Freelens";

  return (
    <ButtonWithReason reason={reason}>
      <Button
        primary={!isEnabled}
        onClick={isEnabled ? onDisable : onEnable}
        disabled={isBusy || Boolean(reason)}
        tooltip={reason}
        tooltipOverrideDisabled
        className={styles.button}
        data-testid="extension-toggle-button"
      >
        {isEnabled ? "Disable" : "Enable"}
      </Button>
    </ButtonWithReason>
  );
};
