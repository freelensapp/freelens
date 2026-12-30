/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useEffect, useRef, useState } from "react";
import productNameInjectable from "../../../common/vars/product-name.injectable";
import requestExternalPrometheusSecretInjectable from "../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";
import { Input } from "../input";
import { SubTitle } from "../layout/sub-title";
import { Select } from "../select";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ExternalPrometheusAuth } from "../../../common/cluster-types";
import type {
  ExternalPrometheusSecretRequest,
  ExternalPrometheusSecretStatus,
} from "../../../features/cluster/external-prometheus-secret/common/channel";
import type { RequestExternalPrometheusSecret } from "../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";

export interface ExternalPrometheusAuthSettingProps {
  cluster: Cluster;
}

interface Dependencies {
  productName: string;
  requestExternalPrometheusSecret: RequestExternalPrometheusSecret;
}

type AuthType = ExternalPrometheusAuth["type"] | "none";

const authTypes: { value: AuthType; label: string }[] = [
  { value: "none", label: "No authentication" },
  { value: "bearer", label: "Bearer token" },
  { value: "basic", label: "User name and password" },
];

const NonInjectedExternalPrometheusAuthSetting = observer(
  ({ cluster, productName, requestExternalPrometheusSecret }: ExternalPrometheusAuthSettingProps & Dependencies) => {
    const { externalAuth, externalUrl } = cluster.preferences.prometheus ?? {};
    const type: AuthType = externalAuth?.type ?? "none";
    const storedUsername = externalAuth?.type === "basic" ? externalAuth.username : "";

    const [username, setUsername] = useState(storedUsername);
    const [secret, setSecret] = useState("");
    const [status, setStatus] = useState<ExternalPrometheusSecretStatus>();
    const [error, setError] = useState<string>();
    const lastRequest = useRef(0);

    const request = async (secretRequest: ExternalPrometheusSecretRequest) => {
      const id = ++lastRequest.current;
      const response = await requestExternalPrometheusSecret(secretRequest);

      // Only the latest request says how things are now.
      if (id !== lastRequest.current) {
        return false;
      }

      setStatus(response.status === "fulfilled" ? response : undefined);
      setError(response.status === "rejected" ? response.message : undefined);

      return response.status === "fulfilled";
    };

    useEffect(() => setUsername(storedUsername), [storedUsername]);

    useEffect(() => {
      setSecret("");

      if (externalUrl && type !== "none") {
        void request({ operation: "status", clusterId: cluster.id, externalUrl });
      }

      return () => {
        lastRequest.current++;
      };
    }, [cluster.id, externalUrl, type]);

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
        void requestExternalPrometheusSecret({ operation: "delete", clusterId: cluster.id });
      }

      saveAuth(
        newType === "none" ? undefined : newType === "basic" ? { type: newType, username: "" } : { type: newType },
      );
    };

    const saveSecret = async () => {
      const trimmed = secret.trim();

      if (trimmed && (await request({ operation: "set", clusterId: cluster.id, externalUrl, secret: trimmed }))) {
        setSecret("");
      }
    };

    const secretName = type === "basic" ? "password" : "token";
    const isUnavailable = status?.isAvailable === false;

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
          {type !== "none" && (
            <>
              <Input
                className="mt-4"
                theme="round-black"
                type="password"
                autoComplete="off"
                value={secret}
                onChange={setSecret}
                onBlur={() => void saveSecret()}
                disabled={isUnavailable}
                placeholder={
                  status?.isStored ? `The ${secretName} is stored. Type a new one to replace it.` : secretName
                }
                data-testid="cluster-prometheus-external-secret"
              />
              {error && (
                <small className="hint" role="alert">
                  {error}
                </small>
              )}
              <small className="hint">
                {isUnavailable
                  ? `This system has no secret store, so ${productName} does not store the ${secretName}. Use a proxy in the cluster that adds the credentials instead.`
                  : `The ${secretName} is stored encrypted, apart from the settings of the cluster, and sent only to the host of this URL. After a change of the host it has to be typed again. Use one that can only read metrics.`}
              </small>
              {/^http:/i.test(externalUrl) && (
                <small className="hint">
                  This URL uses http://, so the {secretName} goes over the network in clear text.
                </small>
              )}
            </>
          )}
        </section>
      </>
    );
  },
);

export const ExternalPrometheusAuthSetting = withInjectables<Dependencies, ExternalPrometheusAuthSettingProps>(
  NonInjectedExternalPrometheusAuthSetting,
  {
    getProps: (di, props) => ({
      ...props,
      productName: di.inject(productNameInjectable),
      requestExternalPrometheusSecret: di.inject(requestExternalPrometheusSecretInjectable),
    }),
  },
);
