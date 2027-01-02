/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { withInjectables } from "@ogre-tools/injectable-react";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";

import type { Cluster } from "../../../common/cluster/cluster";
import type { NavigateToEntitySettings } from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";

interface Dependencies {
  cluster: Cluster | undefined;
  navigateToEntitySettings: NavigateToEntitySettings;
}

const NonInjectedNoMetrics = ({ cluster, navigateToEntitySettings }: Dependencies) => (
  <div className="flex justify-center items-center gap-2" data-testid="no-resource-metrics-message">
    <Icon material="info" />
    <span>Metrics not available at the moment</span>
    {cluster && (
      <span className="cursor-pointer text-(--blue)" onClick={() => navigateToEntitySettings(cluster.id, "metrics")}>
        Check the metrics status
      </span>
    )}
  </div>
);

export const NoMetrics = withInjectables<Dependencies>(NonInjectedNoMetrics, {
  getProps: (di) => ({
    cluster: di.inject(hostedClusterInjectable),
    navigateToEntitySettings: di.inject(navigateToEntitySettingsInjectable),
  }),
});
