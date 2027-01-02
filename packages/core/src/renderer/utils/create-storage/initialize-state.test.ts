/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  readFrameLocalStorageChannel,
  writeFrameLocalStorageChannel,
} from "../../../features/frame-local-storage/common/channels";
import hostedClusterIdInjectable from "../../cluster-frame-context/hosted-cluster-id.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { PortForwardItem } from "../../port-forward/port-forward-item";
import createStorageInjectable from "./create-storage.injectable";
import initializeStateInjectable from "./initialize-state.injectable";

import type { Logger } from "@freelensapp/logger";
import type { RequestFromChannel } from "@freelensapp/messaging";

import type { DiContainer } from "@ogre-tools/injectable";

import type { ForwardedPort } from "../../port-forward/port-forward-item";

describe("the local storage of the frame of a cluster", () => {
  let di: DiContainer;
  let file: unknown;
  let logger: Logger;

  beforeEach(async () => {
    di = getDiForUnitTesting();
    file = {};
    logger = { debug: vi.fn(), error: vi.fn(), info: vi.fn(), silly: vi.fn(), warn: vi.fn() };

    // Electron clones what a frame sends to main, and rejects when it can't
    const requestFromChannel = async (channel: { id: string }, request: any) => {
      const received = structuredClone(request);

      if (channel.id === readFrameLocalStorageChannel.id) {
        return { callWasSuccessful: true, response: file };
      }

      if (channel.id === writeFrameLocalStorageChannel.id) {
        file = received.state;
      }

      return { callWasSuccessful: true };
    };

    di.override(loggerInjectionToken, () => logger);
    di.override(hostedClusterIdInjectable, () => "some-cluster-id");
    di.override(requestFromChannelInjectionToken, () => requestFromChannel as RequestFromChannel);

    await di.inject(initializeStateInjectable).run();
  });

  it("is saved whole when it holds a port-forward, an object with methods of its own", async () => {
    const createStorage = di.inject(createStorageInjectable);
    const portForward: ForwardedPort = {
      kind: "service",
      namespace: "default",
      name: "web",
      port: 80,
      forwardPort: 8080,
      protocol: "http",
      status: "Active",
      address: "localhost",
      hasEnded: false,
    };

    createStorage<ForwardedPort[]>("port_forwards", []).set([new PortForwardItem(portForward)]);
    createStorage("some-key", { sortBy: "name" }).set({ sortBy: "age" });

    await vi.waitFor(() =>
      expect(file).toEqual({
        port_forwards: [portForward],
        "some-key": { sortBy: "age" },
      }),
    );
    expect(logger.error).not.toHaveBeenCalled();
  });
});
