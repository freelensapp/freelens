import { Button } from "@freelensapp/button";
import { Spinner } from "@freelensapp/spinner";
import React from "react";
import styles from "./extension-action-button.module.scss";
import { useExtensionActionButton } from "./use-extension-action-button.hook";

export type ExtensionActionState =
  | "install"
  | "uninstall"
  | "installing"
  | "uninstalling"
  | "update"
  | "updating"
  // Reinstall is offered from the menu only; the button shows it while it runs.
  | "reinstalling";

export interface ExtensionActionButtonProps {
  state: ExtensionActionState;
  /**
   * Disables the button and says why in its tooltip.
   */
  unavailableReason?: string;
  onClick: () => void;
}

export const ExtensionActionButton: React.FC<ExtensionActionButtonProps> = ({ state, unavailableReason, onClick }) => {
  const { label, variant, isSpinnerState } = useExtensionActionButton({ state });

  return (
    <ButtonWithReason reason={unavailableReason}>
      <Button
        primary={variant === "primary"}
        accent={variant === "accent"}
        onClick={onClick}
        disabled={isSpinnerState || Boolean(unavailableReason)}
        aria-label={isSpinnerState ? label : undefined}
        tooltip={unavailableReason}
        tooltipOverrideDisabled
        className={styles.button}
      >
        {isSpinnerState ? <Spinner className={styles.spinner} /> : label}
      </Button>
    </ButtonWithReason>
  );
};

/**
 * A disabled button gets no mouse events, so its tooltip opens on hovering its
 * parent; the wrapper keeps that parent to the button alone.
 */
export const ButtonWithReason = ({ reason, children }: { reason: string | undefined; children: React.ReactElement }) =>
  reason ? <span className={styles.reason}>{children}</span> : children;
