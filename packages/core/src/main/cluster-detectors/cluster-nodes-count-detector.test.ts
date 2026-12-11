/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import k8SRequestInjectable from "../k8s-request.injectable";
import clusterNodeCountDetectorInjectable from "./cluster-nodes-count-detector.injectable";

import type { Cluster } from "../../common/cluster/cluster";
import type { K8sRequest } from "../k8s-request.injectable";

describe("cluster node count detector", () => {
  const cluster = { id: "some-cluster" } as Cluster;
  let k8sRequest: ReturnType<typeof vi.fn<K8sRequest>>;
  let detect: (cluster: Cluster) => Promise<{ value: number; accuracy: number } | null>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    k8sRequest = vi.fn<K8sRequest>();
    di.override(k8SRequestInjectable, () => k8sRequest);
    detect = di.inject(clusterNodeCountDetectorInjectable).detect as typeof detect;
  });

  it("asks for a table of the nodes without their objects", async () => {
    k8sRequest.mockResolvedValue({ kind: "Table", rows: [{}, {}, {}] });

    await detect(cluster);

    expect(k8sRequest).toHaveBeenCalledWith(cluster, "/api/v1/nodes?includeObject=None", {
      headers: { Accept: "application/json;as=Table;g=meta.k8s.io;v=v1, application/json" },
    });
  });

  it("counts the rows of the table", async () => {
    k8sRequest.mockResolvedValue({ kind: "Table", rows: [{}, {}, {}] });

    expect(await detect(cluster)).toEqual({ value: 3, accuracy: 1000 });
  });

  it("counts the items when the server sends a node list instead", async () => {
    k8sRequest.mockResolvedValue({ kind: "NodeList", items: [{}, {}] });

    expect(await detect(cluster)).toEqual({ value: 2, accuracy: 1000 });
  });
});
