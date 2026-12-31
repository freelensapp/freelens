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

const NonInjectedFetchMetrics = observer(({ state }: Dependencies) => (
  <section id="metrics">
    <h2>Metrics</h2>
    <SubTitle title="Fetch metrics" />
    <Switch
      checked={state.fetchMetrics}
      onChange={() => (state.fetchMetrics = !state.fetchMetrics)}
      data-testid="fetch-metrics-switch"
    >
      Fetch the metrics of clusters
    </Switch>
    <div className="hint">
      When disabled, no metrics are requested from Prometheus or Metrics Server, and the views show no usage. The
      Metrics settings of a cluster can override this.
    </div>
  </section>
));

export const FetchMetrics = withInjectables<Dependencies>(NonInjectedFetchMetrics, {
  getProps: (di) => ({
    state: di.inject(userPreferencesStateInjectable),
  }),
});
