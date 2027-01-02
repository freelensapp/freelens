/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ConfigMap } from "@freelensapp/kube-object";
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import directoryForKubeConfigsInjectable from "../../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../common/cluster/cluster";
import isTableColumnHiddenInjectable from "../../../../features/user-preferences/common/is-table-column-hidden.injectable";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../../kube-watch-api/subscribe-stores.injectable";
import currentlyInClusterFrameInjectable from "../../../routes/currently-in-cluster-frame.injectable";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import searchUrlPageParamInjectable from "../../input/search-url-page-param.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { ConfigMaps } from "../config-maps";
import configMapStoreInjectable from "../store.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { RenderResult } from "@testing-library/react";

const createConfigMap = (
  name: string,
  data: Partial<Record<string, string>>,
  binaryData?: Partial<Record<string, string>>,
) =>
  new ConfigMap({
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: {
      name,
      namespace: "default",
      resourceVersion: "1",
      uid: name,
      selfLink: `/api/v1/namespaces/default/configmaps/${name}`,
    },
    data,
    binaryData,
  });

describe("ConfigMaps", () => {
  let di: DiContainer;
  let rendered: RenderResult;

  const search = (text: string) => act(() => di.inject(searchUrlPageParamInjectable).set(text));
  const shownConfigMaps = () => ["branding", "settings"].filter((name) => rendered.queryAllByText(name).length > 0);

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(currentlyInClusterFrameInjectable, () => true);
    di.override(isTableColumnHiddenInjectable, () => () => false);
    di.override(subscribeStoresInjectable, () => () => () => {});

    const cluster = new Cluster({
      contextName: "some-context",
      id: "some-cluster-id",
      kubeConfigPath: "/some/kubeconfig",
      accessibleNamespaces: ["default"],
    });

    di.override(hostedClusterInjectable, () => cluster);

    const configMapStore = di.inject(configMapStoreInjectable);

    configMapStore.items.replace([
      createConfigMap("branding", { title: "Shop" }, { "logo.png": "iVBORw==" }),
      createConfigMap("settings", { "app.yaml": "debug: true" }),
    ]);
    configMapStore.isLoaded = true;

    rendered = renderFor(di)(<ConfigMaps />);
  });

  it("shows the keys of the binary data after the ones of the data", () => {
    expect(rendered.getAllByText("title, logo.png")[0]).toBeInTheDocument();
    expect(rendered.getAllByText("app.yaml")[0]).toBeInTheDocument();
  });

  it("finds a config map by a key of its binary data", () => {
    search("logo.png");

    expect(shownConfigMaps()).toEqual(["branding"]);
  });
});
