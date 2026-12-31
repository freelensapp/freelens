/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useEffect, useState } from "react";
import { SecretField } from "../../../features/address-bound-secrets/renderer/secret-field";
import requestExternalPrometheusSecretInjectable from "../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";
import { Input } from "../input";
import { SubTitle } from "../layout/sub-title";
import { Select } from "../select";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ExternalPrometheusAuth } from "../../../common/cluster-types";
import type { RequestExternalPrometheusSecret } from "../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";

export interface ExternalPrometheusAuthSettingProps {
  cluster: Cluster;
}

interface Dependencies {
  requestExternalPrometheusSecret: RequestExternalPrometheusSecret;
}

type AuthType = ExternalPrometheusAuth["type"] | "none";

const authTypes: { value: AuthType; label: string }[] = [
  { value: "none", label: "No authentication" },
  { value: "bearer", label: "Bearer token" },
  { value: "basic", label: "User name and password" },
];

const NonInjectedExternalPrometheusAuthSetting = observer(
  ({ cluster, requestExternalPrometheusSecret }: ExternalPrometheusAuthSettingProps & Dependencies) => {
    const clusterId = cluster.id;
    const { externalAuth, externalUrl } = cluster.preferences.prometheus ?? {};
    const type: AuthType = externalAuth?.type ?? "none";
    const storedUsername = externalAuth?.type === "basic" ? externalAuth.username : "";
    const [username, setUsername] = useState(storedUsername);

    useEffect(() => setUsername(storedUsername), [storedUsername]);

    // The URL is stored first: a secret belongs to its host.
    if (!externalUrl) {
      return null;
    }

    const saveAuth = (auth: ExternalPrometheusAuth | undefined) => {
      cluster.preferences.prometheus = { ...cluster.preferences.prometheus!, externalAuth: auth };
    };

    const saveType = (newType: AuthType) => {
      if (newType === type) {
        return;
      }

      // A token is not a password, so what was stored for the previous type goes away with it.
      if (type !== "none") {
        void requestExternalPrometheusSecret({ operation: "delete", clusterId });
      }

      saveAuth(
        newType === "none" ? undefined : newType === "basic" ? { type: newType, username: "" } : { type: newType },
      );
    };

    const secretName = type === "basic" ? "password" : "token";

    return (
      <>
        <hr />
        <section data-testid="cluster-prometheus-external-auth">
          <SubTitle title="Authentication" />
          <Select
            id="cluster-prometheus-external-auth-input"
            value={type}
            onChange={(option) => saveType(option?.value ?? "none")}
            options={authTypes.map((option) => ({ ...option, isSelected: option.value === type }))}
            themeName="lens"
          />
          {type === "basic" && (
            <Input
              className="mt-4"
              theme="round-black"
              value={username}
              onChange={setUsername}
              onBlur={() => saveAuth({ type: "basic", username: username.trim() })}
              placeholder="User name"
            />
          )}
        </section>
        {type !== "none" && (
          <SecretField
            className="mt-5"
            title={type === "basic" ? "Password" : "Bearer token"}
            secretName={secretName}
            subject={`${clusterId} ${externalUrl} ${type}`}
            hasAddress
            isInSettings={false}
            requestStatus={() => requestExternalPrometheusSecret({ operation: "status", clusterId, externalUrl })}
            storeSecret={(secret) =>
              requestExternalPrometheusSecret({ operation: "set", clusterId, externalUrl, secret })
            }
            removeSecret={() => requestExternalPrometheusSecret({ operation: "delete", clusterId })}
            data-testid="cluster-prometheus-external-secret"
          >
            Use a {secretName} that can only read metrics. A proxy in the cluster that adds the credentials needs none
            here.
            {/^http:/i.test(externalUrl) &&
              ` This URL uses http://, so the ${secretName} goes over the network in clear text.`}
          </SecretField>
        )}
      </>
    );
  },
);

export const ExternalPrometheusAuthSetting = withInjectables<Dependencies, ExternalPrometheusAuthSettingProps>(
  NonInjectedExternalPrometheusAuthSetting,
  {
    getProps: (di, props) => ({
      ...props,
      requestExternalPrometheusSecret: di.inject(requestExternalPrometheusSecretInjectable),
    }),
  },
);
