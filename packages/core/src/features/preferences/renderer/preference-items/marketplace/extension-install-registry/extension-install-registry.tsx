/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { runInAction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { Input } from "../../../../../../renderer/components/input";
import { inputValidator } from "../../../../../../renderer/components/input/input_validators";
import { SubTitle } from "../../../../../../renderer/components/layout/sub-title";
import {
  defaultExtensionRegistryUrl,
  defaultExtensionRegistryUrlLocation,
} from "../../../../../user-preferences/common/preferences-helpers";
import userPreferencesStateInjectable from "../../../../../user-preferences/common/state.injectable";

import type { UserPreferencesState } from "../../../../../user-preferences/common/state.injectable";

interface Dependencies {
  state: UserPreferencesState;
}

const isUrl = (value: string) => {
  try {
    return Boolean(new URL(value));
  } catch {
    return false;
  }
};

const isEmptyOrUrl = inputValidator({
  message: () => "A URL, or empty for the default registry",
  validate: (value) => !value.trim() || isUrl(value.trim()),
});

const NonInjectedExtensionInstallRegistry = observer(({ state }: Dependencies) => {
  const [url, setUrl] = React.useState(state.extensionRegistryUrl.customUrl ?? "");

  const save = () => {
    const value = url.trim();

    if (!value) {
      runInAction(() => (state.extensionRegistryUrl = { location: defaultExtensionRegistryUrlLocation }));
    } else if (isUrl(value)) {
      runInAction(() => (state.extensionRegistryUrl = { location: "custom", customUrl: value }));
    }
  };

  return (
    <section id="extensionRegistryUrl">
      <SubTitle title="Extension Registry" />
      <Input
        theme="round-black"
        validators={isEmptyOrUrl}
        value={url}
        onChange={setUrl}
        onBlur={save}
        placeholder="Custom Extension Registry URL..."
      />
      <small className="hint">
        {"The registry for installing extensions by name. "}
        {`Leave it empty to use the default registry (${defaultExtensionRegistryUrl}).`}
      </small>
    </section>
  );
});

export const ExtensionInstallRegistry = withInjectables<Dependencies>(NonInjectedExtensionInstallRegistry, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
