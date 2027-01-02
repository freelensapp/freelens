/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortForwardStore } from "./port-forward-store";

import type { JsonApi } from "@freelensapp/json-api";
import type { Logger } from "@freelensapp/logger";

import type { Mock } from "vitest";

import type { StorageLayer } from "../../utils/storage-helper";
import type { ForwardedPort } from "../port-forward-item";

const service = { kind: "service", namespace: "default", name: "checkout", port: 80 };
const pod = { kind: "pod", namespace: "default", name: "checkout-6fd57b4554-9khrk", port: 8080 };

describe("PortForwardStore", () => {
  let saved: ForwardedPort[] | undefined;
  let post: Mock<(path: string, params: { query: { forwardPort: number } }) => Promise<{ port: number }>>;
  let notifyErrorPortForwarding: Mock<(message: string, id?: string) => void>;
  let disposers: (() => void)[];

  // the same as a launch of the app: the store starts what the previous one saved
  const launch = async () => {
    const store = new PortForwardStore({
      storage: {
        get: () => saved,
        // the file keeps only what JSON does
        set: (portForwards: ForwardedPort[]) => {
          saved = JSON.parse(JSON.stringify(portForwards));
        },
      } as unknown as StorageLayer<ForwardedPort[] | undefined>,
      apiBase: { post, del: vi.fn(async () => ({ status: true })) } as unknown as JsonApi,
      logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), silly: vi.fn(), warn: vi.fn() } as Logger,
      notifyErrorPortForwarding,
      requestActivePortForward: async () => undefined,
    });

    disposers.push(store.watch());
    await vi.waitFor(() => expect(store.getPortForwards()).toHaveLength(saved?.length ?? 0));

    return store;
  };
  const statuses = (store: PortForwardStore) => store.getPortForwards().map(({ kind, status }) => `${kind} ${status}`);

  beforeEach(() => {
    saved = undefined;
    disposers = [];
    post = vi.fn(async (_path, { query }) => ({ port: query.forwardPort }));
    notifyErrorPortForwarding = vi.fn();
  });

  afterEach(() => {
    disposers.forEach((dispose) => dispose());
  });

  it("shows a port-forward that has ended as stopped, and says so once", async () => {
    const store = await launch();

    await store.add({ ...service, forwardPort: 18091 });
    await store.add({ ...pod, forwardPort: 18092 });
    expect(statuses(store)).toEqual(["service Active", "pod Active"]);

    store.setEnded(service);
    store.setEnded(service);

    expect(statuses(store)).toEqual(["service Disabled", "pod Active"]);
    expect(notifyErrorPortForwarding.mock.calls).toEqual([
      ["The port-forward from the local port 18091 to the service checkout has ended", "port-forward-ended"],
    ]);
  });

  it("names all the port-forwards that have ended in the notification that takes the place of the first", async () => {
    const store = await launch();

    await store.add({ ...service, forwardPort: 18091 });
    await store.add({ ...pod, forwardPort: 18092 });
    await store.add({ ...service, port: 443, forwardPort: 18093 });
    store.setEnded(service);
    store.setEnded(pod);

    expect(notifyErrorPortForwarding.mock.calls).toEqual([
      ["The port-forward from the local port 18091 to the service checkout has ended", "port-forward-ended"],
      ["The port-forwards from the local ports 18091, 18092 have ended", "port-forward-ended"],
    ]);

    await store.start({ ...service, forwardPort: 18091 });
    await store.start({ ...pod, forwardPort: 18092 });
    notifyErrorPortForwarding.mockClear();
    store.setEnded(pod);

    expect(notifyErrorPortForwarding.mock.calls).toEqual([
      [`The port-forward from the local port 18092 to the pod ${pod.name} has ended`, "port-forward-ended"],
    ]);
  });

  it("starts a port-forward that has ended again", async () => {
    const store = await launch();

    await store.add({ ...service, forwardPort: 18091 });
    store.setEnded(service);

    const started = await store.start({ ...service, forwardPort: 18091 });

    expect(started).toMatchObject({ status: "Active", forwardPort: 18091 });
    expect(statuses(store)).toEqual(["service Active"]);
  });

  it("ignores a port-forward that is not in the list, or that the user has stopped", async () => {
    const store = await launch();

    await store.add({ ...service, forwardPort: 18091 });
    await store.stop({ ...service, forwardPort: 18091 });
    store.setEnded(service);
    store.setEnded(pod);

    expect(statuses(store)).toEqual(["service Disabled"]);
    expect(notifyErrorPortForwarding).not.toHaveBeenCalled();
  });

  it("starts the port-forward that has ended again at the next launch, not the one that the user stopped", async () => {
    const before = await launch();

    await before.add({ ...service, forwardPort: 18091 });
    await before.add({ ...pod, forwardPort: 18092 });
    before.setEnded(service);
    await before.stop({ ...pod, forwardPort: 18092 });
    expect(statuses(before)).toEqual(["service Disabled", "pod Disabled"]);
    post.mockClear();

    const after = await launch();

    await vi.waitFor(() => expect(statuses(after).sort()).toEqual(["pod Disabled", "service Active"]));
    expect(post.mock.calls.map(([path]) => path)).toEqual(["/pods/port-forward/default/service/checkout"]);
  });

  it("does not start again at the next launch a port-forward that has ended and that could not be started", async () => {
    const before = await launch();

    await before.add({ ...service, forwardPort: 18091 });
    before.setEnded(service);
    post.mockRejectedValueOnce(new Error("Failed to forward port 80"));
    await before.start({ ...service, forwardPort: 18091 });
    expect(statuses(before)).toEqual(["service Disabled"]);
    post.mockClear();

    const after = await launch();

    expect(statuses(after)).toEqual(["service Disabled"]);
    expect(post).not.toHaveBeenCalled();
  });
});
