/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./secret.scss";

import { Icon } from "@freelensapp/icon";
import { secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { showCheckedErrorNotificationInjectable } from "@freelensapp/notifications";
import { prevDefault } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import React from "react";

import type { SecretApi } from "@freelensapp/kube-api";
import type { Secret } from "@freelensapp/kube-object";
import type { ShowCheckedErrorNotification } from "@freelensapp/notifications";
import type { StrictReactNode } from "@freelensapp/utilities";

export interface ServiceAccountsSecretProps {
  secret: Secret | string;
}

interface Dependencies {
  secretApi: SecretApi;
  showCheckedErrorNotification: ShowCheckedErrorNotification;
}

interface State {
  loading: boolean;
  /** The secret as it was read to show its token. */
  revealedSecret?: Secret;
}

interface RenderRowArgs {
  name: string;
  value: StrictReactNode;
}

class NonInjectedServiceAccountsSecret extends React.Component<ServiceAccountsSecretProps & Dependencies, State> {
  public state: State = {
    loading: false,
  };

  private async revealToken(secret: Secret) {
    const { secretApi, showCheckedErrorNotification } = this.props;

    this.setState({ loading: true });

    try {
      // Read again, as the secret may have changed since the details were opened.
      const revealedSecret = await secretApi.get({ name: secret.getName(), namespace: secret.getNs() });

      if (!revealedSecret) {
        throw new Error("Secret is not found");
      }

      this.setState({ revealedSecret });
    } catch (error) {
      showCheckedErrorNotification(error, "Unknown error occurred while reading the secret");
    } finally {
      this.setState({ loading: false });
    }
  }

  renderSecretValue(secret: Secret) {
    const { loading, revealedSecret } = this.state;

    return (
      <>
        {!revealedSecret && (
          <>
            <span className="asterisks">{"•".repeat(16)}</span>
            <Icon
              small
              material="lock_open"
              tooltip="Show value"
              disabled={loading}
              onClick={prevDefault(() => this.revealToken(secret))}
            />
          </>
        )}
        {revealedSecret && <span className="raw-value">{revealedSecret.getToken()}</span>}
      </>
    );
  }

  renderRow({ name, value }: RenderRowArgs) {
    return (
      <div className="secret-row">
        <span className="name">{name}</span>
        <span className="value">{value}</span>
      </div>
    );
  }

  render() {
    const secret = this.state.revealedSecret ?? this.props.secret;

    return (
      <div className="ServiceAccountsSecret grow shrink-0 basis-0">
        {this.renderRow({
          name: "Name: ",
          value: typeof secret === "string" ? secret : secret.getName(),
        })}
        {this.renderRow({
          name: "Value: ",
          value: typeof secret === "string" ? "<unknown>" : this.renderSecretValue(secret),
        })}
        {this.renderRow({
          name: "Created at: ",
          value:
            typeof secret === "string" || !secret.metadata.creationTimestamp
              ? "<unknown>"
              : new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "short" }).format(
                  new Date(secret.metadata.creationTimestamp),
                ),
        })}
        {this.renderRow({
          name: "Type: ",
          value: typeof secret === "string" ? "<unknown>" : secret.type,
        })}
      </div>
    );
  }
}

export const ServiceAccountsSecret = withInjectables<Dependencies, ServiceAccountsSecretProps>(
  NonInjectedServiceAccountsSecret,
  {
    getProps: (di, props) => ({
      ...props,
      secretApi: di.inject(secretApiInjectable),
      showCheckedErrorNotification: di.inject(showCheckedErrorNotificationInjectable),
    }),
  },
);
