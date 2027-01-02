/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { ProxyFields } from "../../../../../proxy-password/renderer/proxy-fields";
import userPreferencesStateInjectable from "../../../../../user-preferences/common/state.injectable";

import type { UserPreferencesState } from "../../../../../user-preferences/common/state.injectable";

interface Dependencies {
  state: UserPreferencesState;
}

const NonInjectedHttpProxyUrl = observer(({ state }: Dependencies) => (
  <ProxyFields
    owner={{ kind: "application" }}
    url={state.httpsProxy || ""}
    saveUrl={(url) => (state.httpsProxy = url)}
    placeholder="Type proxy url (example: http://proxy.acme.org:8080)"
  >
    Proxy for the connections of the application: downloads, update checks, Helm and extensions. Takes an http://,
    https:// or socks5:// URL. It is also HTTPS_PROXY in the terminal outside clusters, with the password: reopen the
    terminal after changing it. What the window loads itself, such as the icons of the marketplace, goes through it
    without the user name and password, which Chromium does not take.
  </ProxyFields>
));

export const HttpProxyUrl = withInjectables<Dependencies>(NonInjectedHttpProxyUrl, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
