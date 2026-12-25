/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { SubTitle } from "../../../../../../renderer/components/layout/sub-title";
import { Switch } from "../../../../../../renderer/components/switch";
import userPreferencesStateInjectable from "../../../../../user-preferences/common/state.injectable";

import type { UserPreferencesState } from "../../../../../user-preferences/common/state.injectable";

interface Dependencies {
  state: UserPreferencesState;
}

const NonInjectedStartUp = observer(({ state }: Dependencies) => (
  <section id="other">
    <SubTitle title="Start-up" />
    <div className="flex flex-col gap-2">
      <Switch checked={state.openAtLogin} onChange={() => (state.openAtLogin = !state.openAtLogin)}>
        Automatically start Freelens on login
      </Switch>
      <Switch checked={state.showSplashScreen} onChange={() => (state.showSplashScreen = !state.showSplashScreen)}>
        Show splash screen
      </Switch>
    </div>
  </section>
));

export const StartUp = withInjectables<Dependencies>(NonInjectedStartUp, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
