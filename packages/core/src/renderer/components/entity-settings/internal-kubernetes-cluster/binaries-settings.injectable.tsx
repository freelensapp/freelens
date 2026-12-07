/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { withInjectables } from "@ogre-tools/injectable-react";
import getClusterByIdInjectable from "../../../../features/cluster/storage/common/get-by-id.injectable";
import { ClusterBinariesSetting } from "../../cluster-settings/binaries-setting";
import { entitySettingInjectionToken } from "../token";

import type { GetClusterById } from "../../../../features/cluster/storage/common/get-by-id.injectable";
import type { EntitySettingViewProps } from "../extension-registrator.injectable";

interface Dependencies {
  getClusterById: GetClusterById;
}

function NonInjectedBinariesKubernetesClusterSettings({
  entity,
  getClusterById,
}: EntitySettingViewProps & Dependencies) {
  const cluster = getClusterById(entity.getId());

  if (!cluster) {
    return null;
  }

  return (
    <section>
      <ClusterBinariesSetting cluster={cluster} />
    </section>
  );
}

const BinariesKubernetesClusterSettings = withInjectables<Dependencies, EntitySettingViewProps>(
  NonInjectedBinariesKubernetesClusterSettings,
  {
    getProps: (di, props) => ({
      ...props,
      getClusterById: di.inject(getClusterByIdInjectable),
    }),
  },
);

const binariesKubernetesClusterEntitySettingsInjectable = getInjectable({
  id: "binaries-kubernetes-cluster-entity-settings",
  instantiate: () => ({
    apiVersions: new Set(["entity.k8slens.dev/v1alpha1"]),
    kind: "KubernetesCluster",
    title: "Kubectl and Helm",
    group: "Settings",
    id: "binaries",
    orderNumber: 25,
    components: {
      View: BinariesKubernetesClusterSettings,
    },
  }),
  injectionToken: entitySettingInjectionToken,
});

export default binariesKubernetesClusterEntitySettingsInjectable;
