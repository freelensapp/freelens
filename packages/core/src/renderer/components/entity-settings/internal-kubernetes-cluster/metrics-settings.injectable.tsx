/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { withInjectables } from "@ogre-tools/injectable-react";
import { ClusterMetricsStatus } from "../../../../features/cluster/metrics-status/renderer/metrics-status";
import getClusterByIdInjectable from "../../../../features/cluster/storage/common/get-by-id.injectable";
import { ClusterFetchMetricsSetting } from "../../cluster-settings/fetch-metrics-setting";
import { ClusterMetricsSetting } from "../../cluster-settings/metrics-setting";
import { ClusterPrometheusSetting } from "../../cluster-settings/prometheus-setting";
import { ShowMetricsSetting } from "../../cluster-settings/show-metrics";
import { entitySettingInjectionToken } from "../token";

import type { GetClusterById } from "../../../../features/cluster/storage/common/get-by-id.injectable";
import type { EntitySettingViewProps } from "../extension-registrator.injectable";

interface Dependencies {
  getClusterById: GetClusterById;
}

function NonInjectedMetricsKubernetesClusterSettings({
  entity,
  getClusterById,
}: EntitySettingViewProps & Dependencies) {
  const cluster = getClusterById(entity.getId());

  if (!cluster) {
    return null;
  }

  return (
    <section>
      <section>
        <ClusterFetchMetricsSetting cluster={cluster} />
      </section>
      <hr />
      <ClusterMetricsStatus cluster={cluster} />
      <hr />
      <section>
        <ClusterPrometheusSetting cluster={cluster} />
      </section>
      <hr />
      <section>
        <ClusterMetricsSetting cluster={cluster} />
        <ShowMetricsSetting cluster={cluster} />
      </section>
    </section>
  );
}

const MetricsKubernetesClusterSettings = withInjectables<Dependencies, EntitySettingViewProps>(
  NonInjectedMetricsKubernetesClusterSettings,
  {
    getProps: (di, props) => ({
      ...props,
      getClusterById: di.inject(getClusterByIdInjectable),
    }),
  },
);

const metricsKubernetesClusterEntitySettingsInjectable = getInjectable({
  id: "metrics-kubernetes-cluster-entity-settings",
  instantiate: () => ({
    apiVersions: new Set(["entity.k8slens.dev/v1alpha1"]),
    kind: "KubernetesCluster",
    title: "Metrics",
    group: "Settings",
    id: "metrics",
    orderNumber: 40,
    components: {
      View: MetricsKubernetesClusterSettings,
    },
  }),
  injectionToken: entitySettingInjectionToken,
});

export default metricsKubernetesClusterEntitySettingsInjectable;
