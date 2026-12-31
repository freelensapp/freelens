/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import k8sRequestInjectable from "../k8s-request.injectable";
import requestKubeApiResourcesForInjectable from "./request-kube-api-resources-for.injectable";

import type { V1APIResource } from "@kubernetes/client-node";

import type { Cluster } from "../../common/cluster/cluster";
import type { RequestKubeApiResources } from "./request-kube-api-resources-for.injectable";

describe("requesting the kube API resources of one group version", () => {
  let requestKubeApiResources: RequestKubeApiResources;
  let resources: V1APIResource[];

  const apiResource = (name: string, shortNames?: string[]): V1APIResource => ({
    name,
    kind: "SomeKind",
    namespaced: true,
    singularName: "",
    verbs: ["list"],
    ...(shortNames ? { shortNames } : {}),
  });

  beforeEach(() => {
    const di = getDiForUnitTesting();

    resources = [];
    di.override(k8sRequestInjectable, () => async () => ({ resources }));

    requestKubeApiResources = di.inject(requestKubeApiResourcesForInjectable)({ id: "some-cluster-id" } as Cluster);
  });

  const request = () => requestKubeApiResources({ group: "apps", version: "v1", path: "/apis/apps/v1" });

  it("keeps the short names that the API reports", async () => {
    resources = [apiResource("deployments", ["deploy"])];

    expect(await request()).toEqual({
      callWasSuccessful: true,
      response: [
        {
          apiName: "deployments",
          kind: "SomeKind",
          group: "apps",
          version: "v1",
          namespaced: true,
          shortNames: ["deploy"],
        },
      ],
    });
  });

  it("leaves the short names out when the API reports none", async () => {
    resources = [apiResource("deployments")];

    const result = await request();

    expect(result.callWasSuccessful && result.response[0]).not.toHaveProperty("shortNames");
  });

  it("leaves the short names out when the API reports an empty list", async () => {
    resources = [apiResource("deployments", [])];

    const result = await request();

    expect(result.callWasSuccessful && result.response[0]).not.toHaveProperty("shortNames");
  });
});
