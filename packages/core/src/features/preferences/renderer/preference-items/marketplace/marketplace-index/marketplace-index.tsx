/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { runInAction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { Input } from "../../../../../../renderer/components/input";
import { inputValidator } from "../../../../../../renderer/components/input/input_validators";
import { SubTitle } from "../../../../../../renderer/components/layout/sub-title";
import { defaultMarketplaceIndexUrl } from "../../../../../user-preferences/common/preferences-helpers";
import userPreferencesStateInjectable from "../../../../../user-preferences/common/state.injectable";

import type { UserPreferencesState } from "../../../../../user-preferences/common/state.injectable";

interface Dependencies {
  state: UserPreferencesState;
}

/**
 * The index names the tarballs and their digests, so it is only as trustworthy
 * as the connection it came over.
 */
const isHttpsUrl = (value: string) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

const isEmptyOrHttpsUrl = inputValidator({
  message: () => "An https:// URL, or empty for the default index",
  validate: (value) => !value.trim() || isHttpsUrl(value.trim()),
});

const NonInjectedMarketplaceIndex = observer(({ state }: Dependencies) => {
  const [url, setUrl] = React.useState(state.marketplaceIndexUrl ?? "");

  const save = () => {
    const value = url.trim();

    if (!value || isHttpsUrl(value)) {
      runInAction(() => (state.marketplaceIndexUrl = value || undefined));
    }
  };

  return (
    <section id="marketplaceIndexUrl">
      <SubTitle title="Extension Marketplace Index" />
      <Input
        theme="round-black"
        validators={isEmptyOrHttpsUrl}
        value={url}
        onChange={setUrl}
        onBlur={save}
        placeholder="Custom Marketplace Index URL..."
      />
      <small className="hint">
        {"The list of extensions the Marketplace tab offers. "}
        {`Leave it empty to use the default index (${defaultMarketplaceIndexUrl}).`}
      </small>
    </section>
  );
});

export const MarketplaceIndex = withInjectables<Dependencies>(NonInjectedMarketplaceIndex, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
