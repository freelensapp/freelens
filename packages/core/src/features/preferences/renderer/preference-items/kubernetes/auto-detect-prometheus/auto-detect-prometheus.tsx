/**
 * Copyright (c) Freelens Authors. All rights reserved.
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

const NonInjectedAutoDetectPrometheus = observer(({ state }: Dependencies) => (
  <section id="prometheus">
    <h2>Prometheus</h2>
    <SubTitle title="Auto-detect Prometheus" />
    <Switch
      checked={state.autoDetectPrometheus}
      onChange={() => (state.autoDetectPrometheus = !state.autoDetectPrometheus)}
      data-testid="auto-detect-prometheus-switch"
    >
      Look for Prometheus in clusters without a chosen provider
    </Switch>
    <div className="hint">
      Applies to every cluster set to &quot;Auto Detect Prometheus&quot;. When disabled, such a cluster has no metrics
      until a Prometheus provider is chosen in its settings.
    </div>
  </section>
));

export const AutoDetectPrometheus = withInjectables<Dependencies>(NonInjectedAutoDetectPrometheus, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
