/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { SecretType } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { Link } from "@freelensapp/routing";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { DrawerItem } from "../../drawer";
import getDetailsUrlInjectable from "../../kube-detail-params/get-details-url.injectable";

import type { SecretApi } from "@freelensapp/kube-api";
import type { Secret, ServiceAccount } from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";

import type { GetDetailsUrl } from "../../kube-detail-params/get-details-url.injectable";

export interface ServiceAccountTokensProps {
  serviceAccount: ServiceAccount;
}

interface Dependencies {
  secretApi: SecretApi;
  getDetailsUrl: GetDetailsUrl;
  logger: Logger;
}

/**
 * Links to the token Secrets that are annotated with the name of the account,
 * also when the account does not name them itself.
 */
@observer
class NonInjectedServiceAccountTokens extends React.Component<ServiceAccountTokensProps & Dependencies> {
  private readonly tokens = observable.array<Secret>([], { deep: false });

  componentDidMount(): void {
    void this.loadTokens();
  }

  private async loadTokens() {
    const { serviceAccount, secretApi, logger } = this.props;
    const namespace = serviceAccount.getNs();

    try {
      const secrets = await secretApi.list(
        // A key of its own: this partial list must not move the position the
        // watch of all the secrets of the namespace resumes from.
        { namespace, resourceVersionKey: `service-account-tokens/${namespace}` },
        { fieldSelector: `type=${SecretType.ServiceAccountToken}` },
      );
      const tokens = (secrets ?? []).filter(
        (secret) => secret.metadata.annotations?.["kubernetes.io/service-account.name"] === serviceAccount.getName(),
      );

      runInAction(() => this.tokens.replace(tokens));
    } catch (error) {
      // The user may be allowed to read the account but not to list secrets.
      logger.warn("[ServiceAccountTokens]: failed to list the tokens of a service account", error);
    }
  }

  render() {
    if (this.tokens.length === 0) {
      return null;
    }

    return (
      <DrawerItem name="Tokens" className="links">
        {this.tokens.map((secret) => (
          <Link key={secret.getId()} to={this.props.getDetailsUrl(secret.selfLink)}>
            {secret.getName()}
          </Link>
        ))}
      </DrawerItem>
    );
  }
}

export const ServiceAccountTokens = withInjectables<Dependencies, ServiceAccountTokensProps>(
  NonInjectedServiceAccountTokens,
  {
    getProps: (di, props) => ({
      ...props,
      secretApi: di.inject(secretApiInjectable),
      getDetailsUrl: di.inject(getDetailsUrlInjectable),
      logger: di.inject(loggerInjectionToken),
    }),
  },
);
