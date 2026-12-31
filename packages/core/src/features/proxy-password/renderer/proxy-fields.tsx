/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { useEffect, useState } from "react";
import { Input } from "../../../renderer/components/input";
import { SubTitle } from "../../../renderer/components/layout/sub-title";
import { SecretField } from "../../address-bound-secrets/renderer/secret-field";
import { addressOfProxyUrl, passwordOfProxyUrl, withoutProxyPassword, withProxyPassword } from "../common/proxy-url";
import requestProxyPasswordInjectable from "./request-proxy-password.injectable";

import type { ReactNode } from "react";

import type { InputValidator } from "../../../renderer/components/input";
import type { ProxyOwner } from "../common/channel";
import type { RequestProxyPassword } from "./request-proxy-password.injectable";

export interface ProxyFieldsProps {
  owner: ProxyOwner;
  /** The URL as the settings have it. */
  url: string;
  saveUrl: (url: string) => void;
  id?: string;
  placeholder: string;
  validators?: InputValidator<boolean>;
  children: ReactNode;
}

interface Dependencies {
  requestProxyPassword: RequestProxyPassword;
}

/**
 * The URL of an HTTP proxy and its password. The settings get the URL without the password: a password in a URL that is
 * typed or pasted goes to main, which keeps it encrypted, before the URL is saved.
 */
const NonInjectedProxyFields = ({
  owner,
  url,
  saveUrl,
  id,
  placeholder,
  validators,
  children,
  requestProxyPassword,
}: ProxyFieldsProps & Dependencies) => {
  const shownUrl = withoutProxyPassword(url);
  const passwordInSettings = passwordOfProxyUrl(url);
  const [typedUrl, setTypedUrl] = useState(shownUrl);
  const [error, setError] = useState<string>();
  // Counts the passwords that came with a URL, for the password field to ask for its status again.
  const [pasted, setPasted] = useState(0);

  useEffect(() => setTypedUrl(shownUrl), [shownUrl]);

  const removePasswordFromSettings = () => {
    if (passwordInSettings) {
      saveUrl(shownUrl);
    }
  };

  const save = async () => {
    const newUrl = withoutProxyPassword(typedUrl);
    const password = passwordOfProxyUrl(typedUrl);

    setError(undefined);

    if (password) {
      const response = await requestProxyPassword({ operation: "set", owner, url: newUrl, password });

      if (response.status === "rejected") {
        setError(`${response.message}. The URL is not saved, as it has a password in it.`);

        return;
      }

      saveUrl(newUrl);
      setTypedUrl(newUrl);
      setPasted((count) => count + 1);
    } else if (newUrl === shownUrl) {
      setTypedUrl(shownUrl);
    } else if (!newUrl) {
      saveUrl("");
      void requestProxyPassword({ operation: "delete", owner });
    } else {
      // A password that could not be moved out of the settings stays with its proxy, and goes to no other one.
      const keepsPassword = passwordInSettings && addressOfProxyUrl(newUrl) === addressOfProxyUrl(url);

      saveUrl(keepsPassword ? withProxyPassword(newUrl, passwordInSettings) : newUrl);
    }
  };

  return (
    <>
      <section>
        <SubTitle title="HTTP Proxy" id={id} />
        <Input
          theme="round-black"
          placeholder={placeholder}
          value={typedUrl}
          onChange={setTypedUrl}
          onBlur={() => void save()}
          validators={typedUrl ? validators : undefined}
          data-testid="http-proxy-url"
        />
        {error && (
          <small className="hint" role="alert">
            {error}
          </small>
        )}
        <small className="hint">{children}</small>
      </section>
      <SecretField
        className="mt-5"
        title="HTTP Proxy password"
        secretName="password"
        subject={`${owner.kind === "cluster" ? owner.clusterId : ""} ${shownUrl} ${pasted}`}
        hasAddress={addressOfProxyUrl(shownUrl) !== undefined}
        isInSettings={passwordInSettings !== undefined}
        keepsSpaces
        requestStatus={() => requestProxyPassword({ operation: "status", owner, url: shownUrl })}
        storeSecret={async (password) => {
          const response = await requestProxyPassword({ operation: "set", owner, url: shownUrl, password });

          if (response.status === "fulfilled") {
            removePasswordFromSettings();
          }

          return response;
        }}
        removeSecret={() => {
          removePasswordFromSettings();

          return requestProxyPassword({ operation: "delete", owner });
        }}
        data-testid="http-proxy-password"
      >
        The user name goes into the URL, as in http://user@proxy.acme.org:8080. A password in a URL that you type or
        paste moves here.
      </SecretField>
    </>
  );
};

export const ProxyFields = withInjectables<Dependencies, ProxyFieldsProps>(NonInjectedProxyFields, {
  getProps: (di, props) => ({ ...props, requestProxyPassword: di.inject(requestProxyPasswordInjectable) }),
});
