/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { withInjectables } from "@ogre-tools/injectable-react";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import styles from "./metrics-disabled.module.scss";

import type { Cluster } from "../../../common/cluster/cluster";
import type { NavigateToEntitySettings } from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";

interface Dependencies {
  cluster: Cluster | undefined;
  navigateToEntitySettings: NavigateToEntitySettings;
}

const NonInjectedMetricsDisabled = ({ cluster, navigateToEntitySettings }: Dependencies) => (
  <div className={styles.MetricsDisabled} data-testid="metrics-disabled-message">
    <Icon material="info" small />
    <span>Fetching metrics is disabled.</span>
    {cluster && (
      <span className={styles.link} onClick={() => navigateToEntitySettings(cluster.id, "metrics")}>
        Open cluster settings
      </span>
    )}
  </div>
);

/**
 * In the place of metrics that the "Fetch metrics" settings turn off.
 */
export const MetricsDisabled = withInjectables<Dependencies>(NonInjectedMetricsDisabled, {
  getProps: (di) => ({
    cluster: di.inject(hostedClusterInjectable),
    navigateToEntitySettings: di.inject(navigateToEntitySettingsInjectable),
  }),
});
