/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { runInAction } from "mobx";
import { observer } from "mobx-react";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import { SubTitle } from "../layout/sub-title";
import { Select } from "../select/select";

import type { Cluster } from "../../../common/cluster/cluster";
import type { UserPreferencesState } from "../../../features/user-preferences/common/state.injectable";

export interface ClusterFetchMetricsSettingProps {
  cluster: Cluster;
}

interface Dependencies {
  userPreferences: UserPreferencesState;
}

type FetchMetricsChoice = "global" | "enabled" | "disabled";

const choiceOf = (fetchMetrics: boolean | undefined): FetchMetricsChoice => {
  if (fetchMetrics === undefined) {
    return "global";
  }

  return fetchMetrics ? "enabled" : "disabled";
};

const NonInjectedClusterFetchMetricsSetting = observer(
  ({ cluster, userPreferences }: ClusterFetchMetricsSettingProps & Dependencies) => {
    const options: { value: FetchMetricsChoice; label: string }[] = [
      {
        value: "global",
        label: `From the global preferences (${userPreferences.fetchMetrics ? "enabled" : "disabled"})`,
      },
      { value: "enabled", label: "Enabled" },
      { value: "disabled", label: "Disabled" },
    ];

    return (
      <>
        <SubTitle title="Fetch metrics" />
        <Select
          id="cluster-fetch-metrics-input"
          value={choiceOf(cluster.preferences.fetchMetrics)}
          options={options}
          onChange={(option) => {
            const choice = option?.value ?? "global";

            runInAction(() => {
              cluster.preferences.fetchMetrics = choice === "global" ? undefined : choice === "enabled";
            });
          }}
          themeName="lens"
        />
        <small className="hint">
          When disabled, no metrics of this cluster are requested from Prometheus or Metrics Server.
        </small>
      </>
    );
  },
);

export const ClusterFetchMetricsSetting = withInjectables<Dependencies, ClusterFetchMetricsSettingProps>(
  NonInjectedClusterFetchMetricsSetting,
  {
    getProps: (di, props) => ({
      ...props,
      userPreferences: di.inject(userPreferencesStateInjectable),
    }),
  },
);
