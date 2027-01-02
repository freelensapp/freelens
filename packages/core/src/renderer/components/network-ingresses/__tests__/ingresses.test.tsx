/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Ingress } from "@freelensapp/kube-object";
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
import ingressStoreInjectable from "../ingress-store.injectable";
import { Ingresses } from "../ingresses";

import type { DiContainer } from "@ogre-tools/injectable";
import type { RenderResult } from "@testing-library/react";

const createIngress = (name: string, hosts: (string | undefined)[]) =>
  new Ingress({
    apiVersion: "networking.k8s.io/v1",
    kind: "Ingress",
    metadata: {
      name,
      namespace: "default",
      resourceVersion: "1",
      uid: name,
      selfLink: `/apis/networking.k8s.io/v1/namespaces/default/ingresses/${name}`,
    },
    spec: {
      tls: [],
      rules: hosts.map((host) => ({
        host,
        http: {
          paths: [{ path: "/", pathType: "Prefix", backend: { service: { name: "web", port: { number: 80 } } } }],
        },
      })),
    },
  });

describe("Ingresses", () => {
  let di: DiContainer;
  let rendered: RenderResult;

  const search = (text: string) => act(() => di.inject(searchUrlPageParamInjectable).set(text));
  const shownIngresses = () => ["blog", "fallback", "shop"].filter((name) => rendered.queryAllByText(name).length > 0);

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

    const ingressStore = di.inject(ingressStoreInjectable);

    ingressStore.items.replace([
      createIngress("shop", ["shop.example.com", "checkout.example.com"]),
      createIngress("blog", ["blog.example.org"]),
      createIngress("fallback", [undefined]),
    ]);
    ingressStore.isLoaded = true;

    rendered = renderFor(di)(<Ingresses />);
  });

  it("shows every ingress without a search", () => {
    expect(shownIngresses()).toEqual(["blog", "fallback", "shop"]);
  });

  it("finds an ingress by the host of any of its rules", () => {
    search("checkout.example");

    expect(shownIngresses()).toEqual(["shop"]);
  });

  it("does not take a rule without a host for a match", () => {
    search("undefined");

    expect(shownIngresses()).toEqual([]);
  });
});
