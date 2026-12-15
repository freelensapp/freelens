/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Node } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import createKubeApiInjectable from "../../../common/k8s-api/create-kube-api.injectable";
import freelensProxyPortInjectable from "../../../main/freelens-proxy/freelens-proxy-port.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import { installationIdStateInjectable } from "../../installation-id/main/init.injectable";
import drainAnnotationInjectable from "./drain-annotation.injectable";
import nodeDrainsInjectable, { nodeDrainKey } from "./node-drains.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { IPty } from "node-pty";

import type { CreateKubeApi } from "../../../common/k8s-api/create-kube-api.injectable";

const node = (name: string, drain?: string) =>
  new Node({
    apiVersion: "v1",
    kind: "Node",
    metadata: {
      name,
      uid: name,
      resourceVersion: "1",
      selfLink: `/api/v1/nodes/${name}`,
      ...(drain ? { annotations: { "freelens.app/drain": drain } } : {}),
    },
  });

describe("the drain mark of a node", () => {
  let di: DiContainer;
  const api = { get: vi.fn(), patch: vi.fn(), list: vi.fn() };
  const cluster = new Cluster({ id: "test-cluster", contextName: "test", kubeConfigPath: "/test/config" });

  beforeEach(() => {
    vi.resetAllMocks();
    di = getDiForUnitTesting();
    di.override(installationIdStateInjectable, () => "this-installation");
    di.inject(freelensProxyPortInjectable).set(1111);
    di.override(createKubeApiInjectable, () => (() => api) as unknown as CreateKubeApi);
    api.patch.mockResolvedValue(null);
  });

  it("cordons the node and names this installation", async () => {
    await di.inject(drainAnnotationInjectable).mark(cluster, "worker");

    expect(api.patch).toHaveBeenCalledWith(
      { name: "worker" },
      { metadata: { annotations: { "freelens.app/drain": "this-installation" } }, spec: { unschedulable: true } },
      "merge",
    );
  });

  it("removes only the mark of this installation", async () => {
    await di.inject(drainAnnotationInjectable).unmark(cluster, "worker");

    expect(api.patch).toHaveBeenCalledWith(
      { name: "worker" },
      [
        { op: "test", path: "/metadata/annotations/freelens.app~1drain", value: "this-installation" },
        { op: "remove", path: "/metadata/annotations/freelens.app~1drain" },
      ],
      "json",
    );
  });

  it("leaves the mark of another installation, which fails the test of the patch", async () => {
    api.patch.mockRejectedValue(new Error("the test operation failed"));

    await expect(di.inject(drainAnnotationInjectable).unmark(cluster, "worker")).resolves.toBeUndefined();
  });

  it("reads the installation that drains a node", async () => {
    api.get.mockResolvedValue(node("worker", "another-installation"));

    expect(await di.inject(drainAnnotationInjectable).owner(cluster, "worker")).toBe("another-installation");
  });

  it("removes the marks of this installation that no drain of this run stands behind", async () => {
    api.list.mockResolvedValue([
      node("stale", "this-installation"),
      node("running", "this-installation"),
      node("other", "another-installation"),
      node("plain"),
    ]);
    di.inject(nodeDrainsInjectable).running.set(nodeDrainKey(cluster.id, "running"), {} as IPty);

    await di.inject(drainAnnotationInjectable).unmarkStale(cluster);

    expect(api.patch).toHaveBeenCalledOnce();
    expect(api.patch).toHaveBeenCalledWith({ name: "stale" }, expect.any(Array), "json");
  });
});
