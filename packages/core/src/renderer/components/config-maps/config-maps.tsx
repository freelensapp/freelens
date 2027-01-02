/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./config-maps.scss";

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { KubeObjectAge } from "../kube-object/age";
import { KubeObjectListLayout } from "../kube-object-list-layout";
import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectBadge } from "../namespaces/namespace-select-badge";
import { WithTooltip } from "../with-tooltip";
import configMapStoreInjectable from "./store.injectable";

import type { ConfigMap } from "@freelensapp/kube-object";

import type { ConfigMapStore } from "./store";

enum columnId {
  name = "name",
  namespace = "namespace",
  keys = "keys",
  age = "age",
}

interface Dependencies {
  configMapStore: ConfigMapStore;
}

const getAllKeys = (configMap: ConfigMap) => [...configMap.getKeys(), ...Object.keys(configMap.binaryData)];

@observer
class NonInjectedConfigMaps extends React.Component<Dependencies> {
  render() {
    return (
      <SiblingsInTabLayout>
        <KubeObjectListLayout
          isConfigurable
          tableId="configuration_configmaps"
          className="ConfigMaps"
          store={this.props.configMapStore}
          sortingCallbacks={{
            [columnId.name]: (configMap) => configMap.getName(),
            [columnId.namespace]: (configMap) => configMap.getNs(),
            [columnId.keys]: getAllKeys,
            [columnId.age]: (configMap) => -configMap.getCreationTimestamp(),
          }}
          searchFilters={[(configMap) => configMap.getSearchFields(), getAllKeys]}
          renderHeaderTitle="Config Maps"
          renderTableHeader={[
            { title: "Name", className: "name", sortBy: columnId.name, id: columnId.name },
            { title: "Namespace", className: "namespace", sortBy: columnId.namespace, id: columnId.namespace },
            { title: "Keys", className: "keys", sortBy: columnId.keys, id: columnId.keys },
            { title: "Age", className: "age", sortBy: columnId.age, id: columnId.age },
          ]}
          renderTableContents={(configMap) => [
            <WithTooltip>{configMap.getName()}</WithTooltip>,
            <NamespaceSelectBadge key="namespace" namespace={configMap.getNs()} />,
            <WithTooltip>{getAllKeys(configMap).join(", ")}</WithTooltip>,
            <KubeObjectAge key="age" object={configMap} />,
          ]}
        />
      </SiblingsInTabLayout>
    );
  }
}

export const ConfigMaps = withInjectables<Dependencies>(NonInjectedConfigMaps, {
  getProps: (di, props) => ({
    ...props,
    configMapStore: di.inject(configMapStoreInjectable),
  }),
});
