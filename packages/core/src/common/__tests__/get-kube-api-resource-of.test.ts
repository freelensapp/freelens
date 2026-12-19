/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Deployment, Ingress, Pod } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { getKubeApiResourceOf } from "../rbac";

describe("getKubeApiResourceOf", () => {
  it("names the plural and the group of a class in a named group", () => {
    expect(getKubeApiResourceOf(Deployment)).toEqual({ apiName: "deployments", group: "apps" });
  });

  it("names the core group with an empty group", () => {
    expect(getKubeApiResourceOf(Pod)).toEqual({ apiName: "pods", group: "" });
  });

  it("names the group of the API base, not of a fallback", () => {
    expect(getKubeApiResourceOf(Ingress)).toEqual({ apiName: "ingresses", group: "networking.k8s.io" });
  });

  it("refuses a path that is not the API base of a resource", () => {
    expect(() => getKubeApiResourceOf({ apiBase: "/not-an-api" })).toThrow(
      '"/not-an-api" is not the API base of a resource',
    );
  });
});
