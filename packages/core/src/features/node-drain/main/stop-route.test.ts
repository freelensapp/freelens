/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import drainAnnotationInjectable from "./drain-annotation.injectable";
import nodeDrainsInjectable, { nodeDrainKey } from "./node-drains.injectable";
import stopNodeDrainRouteInjectable from "./stop-route.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { IPty } from "node-pty";

import type { DrainAnnotation } from "./drain-annotation.injectable";

describe("stopping a node drain", () => {
  let di: DiContainer;
  const annotation = { owner: vi.fn(), mark: vi.fn(), unmark: vi.fn(), unmarkStale: vi.fn() };
  const cluster = new Cluster({ id: "test-cluster", contextName: "test", kubeConfigPath: "/test/config" });

  const stop = (node: string) =>
    di.inject(stopNodeDrainRouteInjectable).handler({ cluster, payload: { node } } as never);

  beforeEach(() => {
    vi.resetAllMocks();
    di = getDiForUnitTesting();
    di.override(drainAnnotationInjectable, () => annotation as DrainAnnotation);
  });

  it("interrupts the kubectl that drains the node, which removes the mark when it ends", async () => {
    const write = vi.fn();

    di.inject(nodeDrainsInjectable).running.set(nodeDrainKey(cluster.id, "worker"), { write } as unknown as IPty);

    expect(await stop("worker")).toEqual({ response: {} });
    expect(write).toHaveBeenCalledWith("\x03");
    expect(annotation.unmark).not.toHaveBeenCalled();
  });

  it("removes the mark of this installation when no kubectl stands behind it", async () => {
    expect(await stop("worker")).toEqual({ response: {} });
    expect(annotation.unmark).toHaveBeenCalledWith(cluster, "worker");
  });

  it("refuses an invalid node name", async () => {
    expect(await stop("Not A Node")).toMatchObject({ statusCode: 400 });
    expect(annotation.unmark).not.toHaveBeenCalled();
  });
});
