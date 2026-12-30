/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { getPrometheusServiceSource } from "../../../common/cluster/prometheus-service-source";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import productNameInjectable from "../../../common/vars/product-name.injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import styles from "./cluster-no-metrics.module.scss";

import type { Cluster } from "../../../common/cluster/cluster";
import type { NavigateToEntitySettings } from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import type { UserPreferencesState } from "../../../features/user-preferences/common/state.injectable";

export interface ClusterNoMetricsProps {
  className: string;
}

interface Dependencies {
  navigateToEntitySettings: NavigateToEntitySettings;
  cluster: Cluster | undefined;
  productName: string;
  userPreferences: UserPreferencesState;
}

const NonInjectedClusterNoMetrics = observer((props: Dependencies & ClusterNoMetricsProps) => {
  const { className, navigateToEntitySettings, cluster, productName, userPreferences } = props;
  const source = cluster && getPrometheusServiceSource(cluster.preferences, userPreferences.autoDetectPrometheus);

  function openMetricSettingsPage() {
    if (cluster) {
      navigateToEntitySettings(cluster.id, "metrics");
    }
  }

  return (
    <div className={cssNames(styles.ClusterNoMetrics, className)} data-testid="no-metrics-message">
      <Icon material="info" />
      <p>Metrics are not available due to missing or invalid Prometheus configuration.</p>
      {source === "lookup" && (
        <p>
          {`${productName} looks for Prometheus only in the namespaces listed in the cluster settings. If yours is in another one, add its namespace there or set the address of the service.`}
        </p>
      )}
      {source === "none" && (
        <p>Auto-detection of Prometheus is turned off in the preferences. Choose a provider in the cluster settings.</p>
      )}
      <p>
        <span className={styles.link} onClick={openMetricSettingsPage}>
          Open cluster settings
        </span>
      </p>
    </div>
  );
});

export const ClusterNoMetrics = withInjectables<Dependencies, ClusterNoMetricsProps>(
  NonInjectedClusterNoMetrics,

  {
    getProps: (di, props) => ({
      navigateToEntitySettings: di.inject(navigateToEntitySettingsInjectable),
      cluster: di.inject(hostedClusterInjectable),
      productName: di.inject(productNameInjectable),
      userPreferences: di.inject(userPreferencesStateInjectable),
      ...props,
    }),
  },
);
