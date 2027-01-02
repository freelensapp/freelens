/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import hostedClusterIdInjectable from "../cluster-frame-context/hosted-cluster-id.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import portForwardEndedListenerInjectable from "./port-forward-ended-listener.injectable";
import portForwardStoreInjectable from "./port-forward-store/port-forward-store.injectable";

import type { PortForwardStore } from "./port-forward-store/port-forward-store";

const portForward = { clusterId: "staging", kind: "service", namespace: "default", name: "checkout", port: 80 };

describe("port-forward ended listener", () => {
  const receiveInFrameOf = (clusterId: string | undefined) => {
    const di = getDiForUnitTesting();
    const setEnded = vi.fn();
    const createStore = vi.fn(() => ({ setEnded }) as unknown as PortForwardStore);

    di.override(hostedClusterIdInjectable, () => clusterId);
    di.override(portForwardStoreInjectable, createStore);
    di.inject(portForwardEndedListenerInjectable).handler(portForward);

    return { setEnded, createStore };
  };

  it("passes the port-forward to the store of its cluster", () => {
    const { setEnded } = receiveInFrameOf("staging");

    expect(setEnded).toHaveBeenCalledExactlyOnceWith(portForward);
  });

  it.each([
    ["another cluster, which can have the same port-forward", "production"],
    ["no cluster", undefined],
  ])("does nothing in the frame of %s, not even create the store", (_, clusterId) => {
    const { createStore } = receiveInFrameOf(clusterId);

    expect(createStore).not.toHaveBeenCalled();
  });
});
