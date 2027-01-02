/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { AddressBoundSecrets } from "../../address-bound-secrets/main/address-bound-secrets";
import createCredentialsStoreInjectable from "../../extension-credentials/main/create-credentials-store.injectable";
import { addressOfProxyUrl } from "../common/proxy-url";
import { ProxyPasswords } from "./proxy-passwords";

export const proxyPasswordsDirectoryName = "proxy-passwords";

const canBeEncoded = (value: string) => {
  try {
    return encodeURIComponent(value) !== "";
  } catch {
    return false;
  }
};

const proxyPasswordsInjectable = getInjectable({
  id: "proxy-passwords",
  instantiate: (di) =>
    new ProxyPasswords(
      new AddressBoundSecrets({
        store: di.inject(createCredentialsStoreInjectable)(proxyPasswordsDirectoryName),
        key: "password",
        bindingOf: (url) => {
          const address = addressOfProxyUrl(url);

          if (!address) {
            throw new Error("The URL of the proxy is not a valid http://, https:// or socks5:// URL");
          }

          return address;
        },
        assertSecret: (password) => {
          if (typeof password !== "string" || !canBeEncoded(password)) {
            throw new TypeError("The password must be a text that is not empty");
          }
        },
      }),
    ),
});

export default proxyPasswordsInjectable;
