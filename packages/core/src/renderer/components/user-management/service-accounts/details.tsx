/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./details.scss";

import { Icon } from "@freelensapp/icon";
import { secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { Link } from "@freelensapp/routing";
import { Spinner } from "@freelensapp/spinner";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import secretStoreInjectable from "../../config-secrets/store.injectable";
import { DrawerItem, DrawerTitle } from "../../drawer";
import getDetailsUrlInjectable from "../../kube-detail-params/get-details-url.injectable";
import { ServiceAccountsSecret } from "./secret";

import type { SecretApi } from "@freelensapp/kube-api";
import type { Secret, ServiceAccount } from "@freelensapp/kube-object";

import type { SecretStore } from "../../config-secrets/store";
import type { GetDetailsUrl } from "../../kube-detail-params/get-details-url.injectable";
import type { KubeObjectDetailsProps } from "../../kube-object-details";

export interface ServiceAccountsDetailsProps extends KubeObjectDetailsProps<ServiceAccount> {}

interface Dependencies {
  secretApi: SecretApi;
  secretStore: SecretStore;
  getDetailsUrl: GetDetailsUrl;
}

@observer
class NonInjectedServiceAccountsDetails extends React.Component<ServiceAccountsDetailsProps & Dependencies> {
  readonly secrets = observable.array<Secret | string>();
  readonly imagePullSecrets = observable.array<Secret | string>();

  componentDidMount(): void {
    void this.loadSecrets();
  }

  private async loadSecrets() {
    const { object: serviceAccount, secretApi } = this.props;
    const namespace = serviceAccount?.getNs();

    if (!namespace) {
      return;
    }

    // Not from the secret store: it keeps the first secret it loaded by name,
    // also after that one was changed, replaced or deleted.
    const loadSecret = async ({ name }: { name: string }) => {
      try {
        return (await secretApi.get({ name, namespace })) ?? name;
      } catch {
        return name;
      }
    };

    const [secrets, imagePullSecrets] = await Promise.all([
      Promise.all(serviceAccount.getSecrets().map(loadSecret)),
      Promise.all(serviceAccount.getImagePullSecrets().map(loadSecret)),
    ]);

    runInAction(() => {
      this.secrets.replace(secrets);
      this.imagePullSecrets.replace(imagePullSecrets);
    });
  }

  renderSecrets() {
    const { secrets } = this;

    if (!secrets) {
      return <Spinner center />;
    }

    return secrets.map((secret) => (
      <ServiceAccountsSecret key={typeof secret === "string" ? secret : secret.getName()} secret={secret} />
    ));
  }

  renderImagePullSecrets() {
    const { imagePullSecrets } = this;

    if (!imagePullSecrets) {
      return <Spinner center />;
    }

    return this.renderSecretLinks(imagePullSecrets);
  }

  renderSecretLinks(secrets: (Secret | string)[]) {
    return secrets.map((secret) => {
      if (typeof secret === "string") {
        return (
          <div key={secret}>
            {secret}
            <Icon small material="warning" tooltip="Secret is not found" />
          </div>
        );
      }

      return (
        <Link key={secret.getId()} to={this.props.getDetailsUrl(secret.selfLink)}>
          {secret.getName()}
        </Link>
      );
    });
  }

  render() {
    const { object: serviceAccount, secretStore } = this.props;

    if (!serviceAccount) {
      return null;
    }
    const tokens = secretStore.items.filter(
      (secret) =>
        secret.getNs() == serviceAccount.getNs() &&
        secret
          .getAnnotations()
          .some((annot) => annot == `kubernetes.io/service-account.name: ${serviceAccount.getName()}`),
    );
    const imagePullSecrets = serviceAccount.getImagePullSecrets();

    return (
      <div className="ServiceAccountsDetails">
        {tokens.length > 0 && (
          <DrawerItem name="Tokens" className="links">
            {this.renderSecretLinks(tokens)}
          </DrawerItem>
        )}
        {imagePullSecrets.length > 0 && (
          <DrawerItem name="ImagePullSecrets" className="links">
            {this.renderImagePullSecrets()}
          </DrawerItem>
        )}

        <DrawerTitle>Mountable secrets</DrawerTitle>
        <div className="secrets">{this.renderSecrets()}</div>
      </div>
    );
  }
}

export const ServiceAccountsDetails = withInjectables<Dependencies, ServiceAccountsDetailsProps>(
  NonInjectedServiceAccountsDetails,
  {
    getProps: (di, props) => ({
      ...props,
      getDetailsUrl: di.inject(getDetailsUrlInjectable),
      secretApi: di.inject(secretApiInjectable),
      secretStore: di.inject(secretStoreInjectable),
    }),
  },
);
