/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { Input } from "../../../../../../renderer/components/input";
import { SubTitle } from "../../../../../../renderer/components/layout/sub-title";
import userPreferencesStateInjectable from "../../../../../user-preferences/common/state.injectable";

import type { UserPreferencesState } from "../../../../../user-preferences/common/state.injectable";

interface Dependencies {
  state: UserPreferencesState;
}

const NonInjectedHttpProxyUrl = observer(({ state }: Dependencies) => {
  const [proxy, setProxy] = React.useState(state.httpsProxy || "");

  return (
    <section>
      <SubTitle title="HTTP Proxy" />
      <Input
        theme="round-black"
        placeholder="Type proxy url (example: http://proxy.acme.org:8080)"
        value={proxy}
        onChange={(v) => setProxy(v)}
        onBlur={() => (state.httpsProxy = proxy)}
      />
      <small className="hint">
        Proxy for the connections of the application: downloads, update checks, Helm and extensions. Takes an http://,
        https:// or socks5:// URL. It is also HTTPS_PROXY in the terminal outside clusters: reopen the terminal after
        changing it. What the window loads itself, such as the icons of the marketplace, goes through it without the
        user name and password of the URL, which Chromium does not take.
      </small>
    </section>
  );
});

export const HttpProxyUrl = withInjectables<Dependencies>(NonInjectedHttpProxyUrl, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
