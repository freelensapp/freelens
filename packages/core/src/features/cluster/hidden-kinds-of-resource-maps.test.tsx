/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { noop } from "es-toolkit";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import navigateToNetworkMapInjectable from "../../common/front-end-routing/routes/cluster/network/resource-map/navigate-to-network-map.injectable";
import navigateToWorkloadsMapInjectable from "../../common/front-end-routing/routes/cluster/workloads/resource-map/navigate-to-workloads-map.injectable";
import apiManagerInjectable from "../../common/k8s-api/api-manager/manager.injectable";
import readJsonSyncInjectable from "../../main/fs/read-json-sync.injectable";
import writeJsonSyncInjectable from "../../main/fs/write-json-sync.injectable";
import {
  type ApplicationBuilder,
  getApplicationBuilder,
} from "../../renderer/components/test-utils/get-application-builder";
import { advanceFakeTime } from "../../test-utils/use-fake-time";
import userPreferencesStateInjectable from "../user-preferences/common/state.injectable";

import type { RenderResult } from "@testing-library/react";

import type { FakeExtensionOptions } from "../../renderer/components/test-utils/get-extension-fake";

const preferencesFile = "/some-directory-for-app-data/some-product-name/lens-user-store.json";

const pod = { kind: "Pod", apiVersion: "v1" };
const service = { kind: "Service", apiVersion: "v1" };
const gateway = { kind: "Gateway", apiVersion: "gateway.networking.k8s.io/v1" };
const gatewayKey = "gateway.networking.k8s.io/Gateway";

const object = ({ kind, apiVersion }: { kind: string; apiVersion: string }, fields: object = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: {
      name: "web",
      namespace: "shop",
      labels: { app: "web" },
      uid: `${kind}-web`,
      resourceVersion: "1",
      selfLink: `/${kind}/web`,
    },
    ...fields,
  } as any);

/** What the cluster has, by the kind. */
const objects: Record<string, KubeObject[]> = {
  Pod: [object(pod, { spec: { containers: [] }, status: { phase: "Running" } })],
  Service: [object(service, { spec: { selector: { app: "web" }, ports: [{ port: 80 }] } })],
  Gateway: [object(gateway)],
};
const stores = Object.fromEntries(
  Object.entries(objects).map(([kind, contextItems]) => [
    kind,
    observable(
      {
        api: { kind, apiVersionWithGroup: contextItems[0].apiVersion },
        contextItems,
        isLoaded: true,
        failedLoading: false,
        loadErrors: [],
      },
      {},
      { deep: false },
    ),
  ]),
);

const gateways: FakeExtensionOptions = {
  id: "gateways-id",
  name: "gateways",
  rendererOptions: { resourceMaps: [{ maps: ["network"], kinds: [gateway] }] },
};

const webPod = "resource-map-node-/Pod/shop/web";
const webService = "resource-map-node-/Service/shop/web";
const webGateway = `resource-map-node-${gatewayKey}/shop/web`;

describe("hidden kinds of the resource maps", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;

  const storedKinds = () =>
    builder.mainDi.inject(readJsonSyncInjectable)(preferencesFile).preferences?.hiddenResourceMapKinds;

  /** Starts the application with these kinds in the file of the preferences. */
  const start = async (hiddenResourceMapKinds?: unknown) => {
    builder = getApplicationBuilder().setEnvironmentToClusterFrame();
    builder.beforeApplicationStart(({ mainDi }) => {
      mainDi.inject(writeJsonSyncInjectable)(preferencesFile, { preferences: { hiddenResourceMapKinds } });
    });
    rendered = await builder.render();
    builder.allowKubeResource({ apiName: "pods", group: "" });
    builder.allowKubeResource({ apiName: "services", group: "" });
    builder.namespaces.add("shop");
    builder.namespaces.select("shop");

    const apiManager = builder.applicationWindow.only.di.inject(apiManagerInjectable);

    vi.spyOn(apiManager, "getApiByKind").mockImplementation(((kind: string) => stores[kind]?.api) as never);
    vi.spyOn(apiManager, "getApi").mockReturnValue(undefined);
    vi.spyOn(apiManager, "getStore").mockImplementation((({ kind }: { kind: string }) => stores[kind]) as never);
  };
  const restart = async () => {
    const stored = storedKinds();

    rendered.unmount();
    await start(stored);
  };

  const open = async (section: "workloads" | "network") => {
    act(() =>
      builder.navigateWith(section === "workloads" ? navigateToWorkloadsMapInjectable : navigateToNetworkMapInjectable),
    );
    await rendered.findByTestId(`${section}-map-toolbar`);
  };
  const press = (element: HTMLElement) =>
    act(async () => {
      fireEvent.click(element);
      // The builder fakes microtasks too, and the frame sends the next change to main only after one.
      advanceFakeTime(0);
    });
  const click = (label: string) => press(rendered.getByLabelText(label));
  const showAll = () => press(rendered.getByText("Show all"));
  const button = (section: string) => rendered.getByTestId(`${section}-map-toolbar-kinds`);
  const enable = () => act(async () => void builder.extensions.enable(gateways));
  const disable = () => act(async () => void builder.extensions.disable(gateways));

  beforeEach(() => {
    // jsdom has no layout, and does not define it.
    Element.prototype.scrollTo = noop;
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollTo");
  });

  it("stay hidden on their own map when it is opened again, and after a restart", async () => {
    await start();
    await open("workloads");
    await click("Pod (1)");
    await open("network");
    expect(rendered.getByTestId(webPod)).toBeInTheDocument();
    expect(button("network")).toHaveTextContent(/^Kinds/);
    await click("Service (1)");

    const expectBoth = async () => {
      await open("workloads");
      expect(rendered.queryByTestId(webPod)).not.toBeInTheDocument();
      expect(rendered.getByTestId(webService)).toBeInTheDocument();
      expect(button("workloads")).toHaveTextContent("Kinds: 1 hidden");

      await open("network");
      expect(rendered.getByTestId(webPod)).toBeInTheDocument();
      expect(rendered.queryByTestId(webService)).not.toBeInTheDocument();
      expect(button("network")).toHaveTextContent("Kinds: 1 hidden");
    };

    await expectBoth();
    expect(storedKinds()).toEqual([
      ["workloads", ["/Pod"]],
      ["network", ["/Service"]],
    ]);

    await restart();
    await expectBoth();

    await showAll();
    expect(rendered.getByTestId(webService)).toBeInTheDocument();
    expect(storedKinds()).toEqual([["workloads", ["/Pod"]]]);
  });

  it("are not on the map for a moment while it opens", async () => {
    await start([["workloads", ["/Pod"]]]);

    const seen = new Set<string>();
    const note = (records: MutationRecord[]) => {
      for (const node of records.flatMap(({ addedNodes }) => [...addedNodes])) {
        if (!(node instanceof Element)) continue;

        for (const { dataset } of [node, ...node.querySelectorAll("[data-testid]")] as HTMLElement[]) {
          if (dataset.testid) seen.add(dataset.testid);
        }
      }
    };
    const observer = new MutationObserver(note);

    observer.observe(document.body, { childList: true, subtree: true });
    await open("workloads");
    note(observer.takeRecords());
    observer.disconnect();

    expect(seen).toContain(webService);
    expect(seen).not.toContain(webPod);
  });

  it("can be all of the map, which says so and lets the user show them again", async () => {
    await start([["workloads", ["/Pod", "/Service"]]]);
    await open("workloads");

    expect(rendered.getByText("All kinds are hidden")).toBeInTheDocument();
    expect(rendered.getByTestId("workloads-map-summary")).toHaveTextContent(/^0 objects, 2 hidden$/);

    await showAll();
    expect(rendered.getByTestId(webPod)).toBeInTheDocument();
    expect(storedKinds()).toBeUndefined();
  });

  it("stay stored while the extension of a kind is disabled, and are not counted then", async () => {
    await start();
    await enable();
    await open("network");
    await rendered.findByTestId(webGateway);
    await click("Gateway (1)");
    expect(button("network")).toHaveTextContent("Kinds: 1 hidden");

    await disable();
    await waitFor(() => expect(button("network")).toHaveTextContent(/^Kinds(?!:)/));
    expect(rendered.getByTestId("network-map-summary")).toHaveTextContent(/^2 objects$/);
    expect(rendered.getByText("Show all")).toBeDisabled();

    await click("Pod (1)");
    await click("Service (1)");
    await click("Service (1)");
    expect(button("network")).toHaveTextContent("Kinds: 1 hidden");
    await showAll();
    expect(rendered.getByTestId(webPod)).toBeInTheDocument();
    expect(storedKinds()).toEqual([["network", [gatewayKey]]]);

    await restart();
    await open("network");
    expect(button("network")).toHaveTextContent(/^Kinds(?!:)/);

    await enable();
    await waitFor(() => expect(button("network")).toHaveTextContent("Kinds: 1 hidden"));
    expect(rendered.queryByTestId(webGateway)).not.toBeInTheDocument();

    await showAll();
    expect(await rendered.findByTestId(webGateway)).toBeInTheDocument();
    expect(storedKinds()).toBeUndefined();
  });

  it.each([["a text"], [{ workloads: { "/Pod": true } }], [[["workloads", "/Pod"], null]]])(
    "are none when %j is stored, and can be chosen anew",
    async (stored) => {
      await start(stored);
      await open("workloads");
      expect(rendered.getByTestId(webPod)).toBeInTheDocument();

      await click("Pod (1)");
      expect(rendered.queryByTestId(webPod)).not.toBeInTheDocument();
      expect(storedKinds()).toEqual([["workloads", ["/Pod"]]]);
    },
  );

  it("follow the map of another cluster, also on a map that is narrowed down to an object of the kind", async () => {
    await start();
    await open("workloads");
    fireEvent.click(rendered.getByTestId(webPod), { detail: 1 });
    expect(rendered.getByLabelText("Pod (1)")).toBeDisabled();

    // The frame of the other cluster sends its choice to main, which sends it to this one.
    act(() =>
      runInAction(() => {
        builder.mainDi.inject(userPreferencesStateInjectable).hiddenResourceMapKinds = new Map([
          ["workloads", new Set(["/Pod"])],
        ]);
      }),
    );
    await waitFor(() => expect(rendered.getByLabelText("Pod (1)")).not.toBeChecked());

    // The object itself stays, as one that is found while its kind is hidden does.
    expect(rendered.getByTestId(webPod)).toBeInTheDocument();
    expect(rendered.getByLabelText("Pod (1)")).toBeEnabled();
    await click("Pod (1)");
    expect(rendered.getByLabelText("Pod (1)")).toBeChecked();
    expect(rendered.getByLabelText("Pod (1)")).toBeDisabled();
    expect(rendered.getByTestId(webPod)).toBeInTheDocument();
  });
});
