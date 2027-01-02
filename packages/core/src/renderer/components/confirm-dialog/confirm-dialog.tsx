/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./confirm-dialog.scss";

import { Button } from "@freelensapp/button";
import { Icon } from "@freelensapp/icon";
import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { cssNames, noop, prevDefault } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observable } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { Dialog } from "../dialog";
import confirmDialogStateInjectable from "./state.injectable";

import type { ButtonProps } from "@freelensapp/button";
import type { ShowNotification } from "@freelensapp/notifications";
import type { StrictReactNode } from "@freelensapp/utilities";

import type { IObservableValue } from "mobx";

import type { DialogProps } from "../dialog";

export interface ConfirmDialogProps extends Partial<DialogProps> {}

export interface ConfirmDialogParams extends ConfirmDialogBooleanParams {
  ok?: () => any | Promise<any>;
  cancel?: () => any | Promise<any>;
}

export interface ConfirmDialogBooleanParams {
  labelOk?: StrictReactNode;
  labelCancel?: StrictReactNode;
  message: StrictReactNode;
  icon?: StrictReactNode;
  okButtonProps?: Partial<ButtonProps>;
  cancelButtonProps?: Partial<ButtonProps>;
}

interface Dependencies {
  state: IObservableValue<ConfirmDialogParams | undefined>;
  showErrorNotification: ShowNotification;
}

const defaultParams = {
  ok: noop,
  cancel: noop,
  labelOk: "Ok",
  labelCancel: "Cancel",
  icon: <Icon big material="warning" />,
};

const getMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error) {
    return error.message;
  }

  if (error instanceof JsonApiErrorParsed) {
    return error.toString() || fallback;
  }

  return typeof error === "string" ? error : fallback;
};

@observer
class NonInjectedConfirmDialog extends React.Component<ConfirmDialogProps & Dependencies> {
  @observable accessor isSaving = false;

  constructor(props: ConfirmDialogProps & Dependencies) {
    super(props);
  }

  // Plain getter (not @computed): reads this.props, which mobx-react 9 forbids
  // inside a derivation. Read from render, reactivity is preserved by the
  // observer render reaction.
  get params() {
    return Object.assign({}, defaultParams, this.props.state.get() ?? ({} as ConfirmDialogParams));
  }

  ok = async () => {
    const answered = this.props.state.get();

    try {
      this.isSaving = true;
      await (async () => this.params.ok())();
    } catch (error) {
      // The API has already notified the user of a refused request (403).
      if (error instanceof JsonApiErrorParsed && error.isUsedForNotification) {
        return;
      }

      this.props.showErrorNotification(
        <>
          <p>Confirmation action failed:</p>
          <p>{getMessage(error, "Unknown error occurred while ok-ing")}</p>
        </>,
      );
    } finally {
      this.isSaving = false;
      this.dismiss(answered);
    }
  };

  private dismiss(answered: ConfirmDialogParams | undefined) {
    // The answer may have opened another question, which is not to be closed with this one.
    if (this.props.state.get() === answered) {
      this.props.state.set(undefined);
    }
  }

  onClose = () => {
    this.isSaving = false;
  };

  // The Dialog calls this again once the question is gone, when the next one may be here already.
  close = async () => {
    const answered = this.props.state.get();

    try {
      await Promise.resolve(this.params.cancel());
    } catch (error) {
      // The API has already notified the user of a refused request (403).
      if (error instanceof JsonApiErrorParsed && error.isUsedForNotification) {
        return;
      }

      this.props.showErrorNotification(
        <>
          <p>Cancelling action failed:</p>
          <p>{getMessage(error, "Unknown error occurred while cancelling")}</p>
        </>,
      );
    } finally {
      this.isSaving = false;
      this.dismiss(answered);
    }
  };

  render() {
    const { state, className, ...dialogProps } = this.props;
    const isOpen = Boolean(state.get());
    const { icon, labelOk, labelCancel, message, okButtonProps = {}, cancelButtonProps = {} } = this.params;

    return (
      <Dialog
        {...dialogProps}
        className={cssNames("ConfirmDialog", className)}
        isOpen={isOpen}
        onClose={this.onClose}
        close={this.close}
        {...(isOpen ? { "data-testid": "confirmation-dialog" } : {})}
      >
        <div className="confirm-content">
          {icon} {message}
        </div>
        <div className="confirm-buttons">
          <Button
            plain
            className="cancel"
            label={labelCancel}
            onClick={prevDefault(this.close)}
            {...cancelButtonProps}
          />
          <Button
            autoFocus
            primary
            className="ok"
            label={labelOk}
            onClick={prevDefault(this.ok)}
            waiting={this.isSaving}
            data-testid="confirm"
            {...okButtonProps}
          />
        </div>
      </Dialog>
    );
  }
}

export const ConfirmDialog = withInjectables<Dependencies, ConfirmDialogProps>(NonInjectedConfirmDialog, {
  getProps: (di, props) => ({
    ...props,
    state: di.inject(confirmDialogStateInjectable),
    showErrorNotification: di.inject(showErrorNotificationInjectable),
  }),
});
