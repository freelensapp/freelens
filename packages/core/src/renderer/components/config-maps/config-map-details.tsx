/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./config-map-details.scss";

import { Button } from "@freelensapp/button";
import { ConfigMap } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { showErrorNotificationInjectable, showSuccessNotificationInjectable } from "@freelensapp/notifications";
import { withInjectables } from "@ogre-tools/injectable-react";
import { isEqual } from "es-toolkit";
import { observable } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { CopyableMonacoEditor } from "../copyable-monaco-editor/copyable-monaco-editor";
import { DrawerItem, DrawerTitle } from "../drawer";
import configMapStoreInjectable from "./store.injectable";

import type { Logger } from "@freelensapp/logger";
import type { ShowNotification } from "@freelensapp/notifications";

import type { KubeObjectDetailsProps } from "../kube-object-details";
import type { ConfigMapStore } from "./store";

export interface ConfigMapDetailsProps extends KubeObjectDetailsProps<ConfigMap> {}

interface Dependencies {
  configMapStore: ConfigMapStore;
  logger: Logger;
  showSuccessNotification: ShowNotification;
  showErrorNotification: ShowNotification;
}

const formatDecodedSize = (base64: string) => {
  const size = Math.floor((base64.replace(/=+$/, "").length * 3) / 4);

  return size === 1 ? "1 byte" : `${size} bytes`;
};

@observer
class NonInjectedConfigMapDetails extends React.Component<ConfigMapDetailsProps & Dependencies> {
  @observable accessor isSaving = false;
  @observable accessor data = observable.map<string, string | undefined>();

  constructor(props: ConfigMapDetailsProps & Dependencies) {
    super(props);
  }

  componentDidMount() {
    this.showData();
  }

  componentDidUpdate(prevProps: ConfigMapDetailsProps & Dependencies) {
    // The store builds a new object for every change of the config map in the
    // cluster, a change of its metadata only included, while the drawer keeps
    // this component. Show the newest data when the data changed, and keep the
    // unsaved edits when it did not.
    if (!isEqual(prevProps.object?.data, this.props.object?.data)) {
      this.showData();
    }
  }

  private showData() {
    const { object: configMap } = this.props;

    if (configMap) {
      this.data.replace(configMap.data);
    }
  }

  save = () => {
    const { object: configMap, configMapStore } = this.props;

    void (async () => {
      try {
        this.isSaving = true;
        await configMapStore.update(configMap, {
          ...configMap,
          data: Object.fromEntries(this.data),
        });
        this.props.showSuccessNotification(
          <p>
            {"ConfigMap "}
            <b>{configMap.getName()}</b>
            {" successfully updated."}
          </p>,
        );
      } catch (error) {
        this.props.showErrorNotification(`Failed to save config map: ${String(error)}`);
      } finally {
        this.isSaving = false;
      }
    })();
  };

  render() {
    const { object: configMap, logger } = this.props;

    if (!configMap) {
      return null;
    }

    if (!(configMap instanceof ConfigMap)) {
      logger.error("[ConfigMapDetails]: passed object that is not an instanceof ConfigMap", configMap);

      return null;
    }

    const data = Array.from(this.data.entries());
    const binaryData = Object.entries(configMap.binaryData);

    return (
      <div className="ConfigMapDetails">
        {data.length > 0 && (
          <>
            <DrawerTitle>Data</DrawerTitle>
            {data.map(([name, value = ""]) => (
              <div key={name} className="data">
                <div className="name">{name}</div>
                <CopyableMonacoEditor
                  id={`config-map-data-${name}`}
                  style={{
                    resize: "vertical",
                    overflow: "hidden",
                    border: "1px solid var(--borderFaintColor)",
                    borderRadius: "4px",
                  }}
                  value={value}
                  onChange={(v) => this.data.set(name, v)}
                  setInitialHeight
                  options={{
                    scrollbar: {
                      alwaysConsumeMouseWheel: false,
                    },
                  }}
                />
              </div>
            ))}
            <Button primary label="Save" waiting={this.isSaving} className="save-btn" onClick={this.save} />
          </>
        )}
        {binaryData.length > 0 && (
          <>
            <DrawerTitle>Binary Data</DrawerTitle>
            {binaryData.map(([name, value = ""]) => (
              <DrawerItem key={name} name={name} data-testid={`config-map-binary-data-${name}`}>
                {formatDecodedSize(value)}
              </DrawerItem>
            ))}
          </>
        )}
      </div>
    );
  }
}

export const ConfigMapDetails = withInjectables<Dependencies, ConfigMapDetailsProps>(NonInjectedConfigMapDetails, {
  getProps: (di, props) => ({
    ...props,
    configMapStore: di.inject(configMapStoreInjectable),
    showSuccessNotification: di.inject(showSuccessNotificationInjectable),
    showErrorNotification: di.inject(showErrorNotificationInjectable),
    logger: di.inject(loggerInjectionToken),
  }),
});
