/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import { PortForwardStore } from "./port-forward-store";

import type { ForwardedPort } from "../port-forward-item";

function port(name: string, status: ForwardedPort["status"] = "Active"): ForwardedPort {
  return {
    kind: "pod",
    namespace: "default",
    name,
    port: 80,
    forwardPort: 8080,
    protocol: "http",
    status,
    address: "localhost",
  };
}

function createStore() {
  const stopped: string[] = [];
  const started: string[] = [];
  const store = new PortForwardStore({
    storage: {
      isDefaultValue: () => false,
      get: () => undefined,
      set: () => undefined,
      reset: () => undefined,
      merge: () => undefined,
    },
    apiBase: {
      del: vi.fn(async (_path: string) => {
        stopped.push(_path);
      }),
      post: vi.fn(async (path: string) => {
        started.push(path);
        if (path.endsWith("/broken")) {
          throw new Error("port in use");
        }
        return { port: 8080 };
      }),
    } as never,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
    notifyErrorPortForwarding: vi.fn(),
    requestActivePortForward: vi.fn(),
  });

  return { store, stopped, started };
}

describe("PortForwardStore restart", () => {
  it("restarts one active port-forward and leaves a stopped one alone", async () => {
    const { store, stopped, started } = createStore();
    const active = port("web");
    const disabled = port("idle", "Disabled");

    store.portForwards.push(active as never, disabled as never);

    const restarted = await store.restart(active);
    const untouched = await store.restart(disabled);

    expect(restarted?.status).toBe("Active");
    expect(untouched?.status).toBe("Disabled");
    expect(stopped).toHaveLength(1);
    expect(started).toEqual(["/pods/port-forward/default/pod/web"]);
  });

  it("continues restarting the other port-forwards when one cannot start", async () => {
    const { store } = createStore();

    store.portForwards.push(port("web") as never, port("broken") as never, port("api") as never);

    const restarted = await store.restartAll();

    expect(restarted.map((item) => [item.name, item.status])).toEqual([
      ["web", "Active"],
      ["broken", "Disabled"],
      ["api", "Active"],
    ]);
  });
});
