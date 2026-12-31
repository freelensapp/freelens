/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../../kube-watch-api/subscribe-stores.injectable";
import { type DiRender, renderFor } from "../../test-utils/renderFor";
import { DetailsMap } from "./details-map";
import { detailsMapKindsOf } from "./details-map-kinds";

vi.mock("../resource-map", () => ({
  ResourceMap: ({ objects, expand, onObjectClick }: any) => (
    <div data-testid="map">{[objects[0].getName(), expand, onObjectClick].join(" ")}</div>
  ),
}));

describe("the resource map in the details of an object", () => {
  let render: DiRender;
  let scrollInto: () => void;
  const disconnect = vi.fn();
  const deployment = new KubeObject({
    kind: "Deployment",
    apiVersion: "apps/v1",
    metadata: { name: "web", namespace: "shop", uid: "web", resourceVersion: "1", selfLink: "/web" },
  } as any);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          scrollInto = () => act(() => callback([{ isIntersecting: true }]));
          callback([{ isIntersecting: false }]);
        }
        observe() {}
        disconnect = disconnect;
      },
    );

    const di = getDiForUnitTesting();

    di.override(subscribeStoresInjectable, () => () => () => {});
    render = renderFor(di);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("loads only once it is scrolled to", () => {
    const rendered = render(<DetailsMap object={deployment} />);

    expect(rendered.getByText("Resource Map")).toBeInTheDocument();
    expect(rendered.queryByTestId("map")).not.toBeInTheDocument();

    scrollInto();
    expect(rendered.getByTestId("map")).toHaveTextContent("web related details");
    expect(disconnect).toHaveBeenCalled();
  });

  it("is in the details of the kinds whose connections have several levels", () => {
    const isShown = (kind: string, apiVersion: string) => Boolean(detailsMapKindsOf({ kind, apiVersion }));
    const rbac = "rbac.authorization.k8s.io/v1";

    for (const kind of ["Deployment", "StatefulSet", "DaemonSet"]) expect(isShown(kind, "apps/v1")).toBe(true);
    for (const kind of ["CronJob", "Job"]) expect(isShown(kind, "batch/v1")).toBe(true);
    for (const kind of ["Pod", "Service", "PersistentVolumeClaim", "PersistentVolume", "ServiceAccount"]) {
      expect(isShown(kind, "v1")).toBe(true);
    }
    for (const kind of ["Role", "RoleBinding"]) expect(isShown(kind, rbac)).toBe(true);
    expect(isShown("Ingress", "networking.k8s.io/v1")).toBe(true);

    for (const kind of ["Node", "Namespace", "ConfigMap"]) expect(isShown(kind, "v1")).toBe(false);
    expect(isShown("ClusterRole", rbac)).toBe(false);
    expect(isShown("StorageClass", "storage.k8s.io/v1")).toBe(false);
    expect(isShown("Service", "serving.knative.dev/v1")).toBe(false);
  });

  it("has every kind that it shows among those that it loads", () => {
    for (const [kind, apiVersion] of [
      ["Deployment", "apps/v1"],
      ["Job", "batch/v1"],
      ["Pod", "v1"],
      ["PersistentVolume", "v1"],
      ["Role", "rbac.authorization.k8s.io/v1"],
    ]) {
      expect(detailsMapKindsOf({ kind, apiVersion })?.some((other) => other.kind === kind)).toBe(true);
    }
  });
});
