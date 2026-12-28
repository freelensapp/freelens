/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { act, waitFor } from "@testing-library/react";
import { noop } from "es-toolkit";
import { observable } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import navigateToNetworkMapInjectable from "../../../common/front-end-routing/routes/cluster/network/resource-map/navigate-to-network-map.injectable";
import navigateToWorkloadsMapInjectable from "../../../common/front-end-routing/routes/cluster/workloads/resource-map/navigate-to-workloads-map.injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import registeredResourceMapKindsInjectable from "../../../renderer/components/resource-map/registered-kinds.injectable";
import {
  type ApplicationBuilder,
  getApplicationBuilder,
} from "../../../renderer/components/test-utils/get-application-builder";

import type { RenderResult } from "@testing-library/react";

import type { ResourceMapSection } from "../../../renderer/components/resource-map/registration";
import type { ResourceMapKind } from "../../../renderer/components/resource-map/source";
import type { FakeExtensionOptions } from "../../../renderer/components/test-utils/get-extension-fake";

const gateway = { kind: "Gateway", apiVersion: "gateway.networking.k8s.io/v1" };
const service = { kind: "Service", apiVersion: "v1" };

const object = ({ kind, apiVersion }: { kind: string; apiVersion: string }, name: string, spec: object = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: { name, namespace: "shop", uid: `${kind}-${name}`, resourceVersion: "1", selfLink: `/${kind}/${name}` },
    spec,
  } as any);

const extensionWith = (name: string, resourceMaps: unknown): FakeExtensionOptions => ({
  id: `${name}-id`,
  name,
  rendererOptions: { resourceMaps } as FakeExtensionOptions["rendererOptions"],
});
const adding = (...kinds: ResourceMapKind[]) => [{ maps: ["network"], kinds }];

const gateways = extensionWith(
  "gateways",
  adding({
    ...gateway,
    lane: { before: service },
    relate: () => [{ ref: { ...service, name: "web", namespace: "shop" }, label: "routes to" }],
    detailOf: () => "from gateways",
  }),
);

const webGateway = `resource-map-node-gateway.networking.k8s.io/Gateway/shop/web`;
const webService = "resource-map-node-/Service/shop/web";

describe("resource maps of extensions", () => {
  const logError = vi.fn();
  let builder: ApplicationBuilder;
  let rendered: RenderResult;
  /** What the cluster has, by the kind. */
  let objects: Record<string, KubeObject[]>;

  const enable = (...extensions: FakeExtensionOptions[]) =>
    act(async () => {
      builder.extensions.enable(...extensions);
    });
  const disable = (...extensions: FakeExtensionOptions[]) =>
    act(async () => {
      builder.extensions.disable(...extensions);
    });
  const kindsOf = (section: ResourceMapSection) =>
    builder.applicationWindow.only.di
      .inject(registeredResourceMapKindsInjectable, section)
      .get()
      .map(({ kind }) => kind);

  beforeEach(async () => {
    logError.mockClear();
    // jsdom has no layout, and does not define it.
    Element.prototype.scrollTo = noop;
    objects = {
      Ingress: [],
      Service: [object(service, "web", { ports: [{ port: 80 }] })],
      Deployment: [],
      ReplicaSet: [],
      StatefulSet: [],
      DaemonSet: [],
      Pod: [],
      Gateway: [object(gateway, "web")],
    };

    builder = getApplicationBuilder().setEnvironmentToClusterFrame();
    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.override(loggerInjectionToken, () => ({
        error: logError,
        warn: noop,
        info: noop,
        debug: noop,
        silly: noop,
      }));
    });
    rendered = await builder.render();
    builder.allowKubeResource({ apiName: "services", group: "" });
    builder.namespaces.add("shop");
    builder.namespaces.select("shop");

    const apiManager = builder.applicationWindow.only.di.inject(apiManagerInjectable);
    const apiOf = (kind: string) =>
      objects[kind] && { kind, apiVersionWithGroup: objects[kind][0]?.apiVersion ?? kind };

    vi.spyOn(apiManager, "getApiByKind").mockImplementation(((kind: string) => apiOf(kind)) as never);
    vi.spyOn(apiManager, "getApi").mockReturnValue(undefined);
    vi.spyOn(apiManager, "getStore").mockImplementation((({ kind }: { kind: string }) =>
      observable(
        {
          api: apiOf(kind),
          contextItems: objects[kind],
          isLoaded: true,
          failedLoading: false,
          loadErrors: [],
        },
        {},
        { deep: false },
      )) as never);

    builder.navigateWith(navigateToNetworkMapInjectable);
    await rendered.findByTestId(webService);
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollTo");
  });

  it("come and go on an open map when their extension is enabled and disabled", async () => {
    expect(rendered.queryByTestId(webGateway)).not.toBeInTheDocument();

    await enable(gateways);
    expect(await rendered.findByTestId(webGateway)).toHaveAccessibleName("Gateway, web, from gateways");

    await disable(gateways);
    await waitFor(() => expect(rendered.queryByTestId(webGateway)).not.toBeInTheDocument());
    expect(await rendered.findByTestId(webService)).toBeInTheDocument();

    await enable(gateways);
    expect(await rendered.findByTestId(webGateway)).toBeInTheDocument();
  });

  it("are on the maps that the registrations name, and on no other", async () => {
    await enable(
      extensionWith("several", [
        { maps: ["network", "workloads"], kinds: [gateway] },
        { maps: ["storage"], kinds: [{ kind: "Bucket", apiVersion: "example.com/v1" }] },
      ]),
    );
    await rendered.findByTestId(webGateway);

    expect(kindsOf("network")).toEqual(["Gateway"]);
    expect(kindsOf("workloads")).toEqual(["Gateway"]);
    expect(kindsOf("storage")).toEqual(["Bucket"]);
    expect(kindsOf("access-control")).toEqual([]);
  });

  it("can say more about a kind of the map, which stays as the application shows it", async () => {
    await enable(
      extensionWith(
        "mesh",
        adding({
          ...service,
          onlyConnected: true,
          shortName: "MESH",
          lane: { after: { kind: "Pod", apiVersion: "v1" } },
          detailOf: () => "in the mesh",
          statusOf: () => ({ health: "warning", status: "No mTLS" }),
        }),
      ),
    );

    // It is connected with nothing, and still on the map.
    await waitFor(() =>
      expect(rendered.getByTestId(webService)).toHaveAccessibleName("Service, web, No mTLS, in the mesh"),
    );

    await act(async () => rendered.getByTestId("network-map-toolbar-style").click());
    expect(rendered.getByTestId(webService)).toHaveTextContent(/^SVCweb$/);
  });

  it("can place a kind of the map a second time, next to their own", async () => {
    const release = { kind: "Release", apiVersion: "example.com/v1" };
    const deployment = { kind: "Deployment", apiVersion: "apps/v1" };
    const configMap = { kind: "ConfigMap", apiVersion: "v1" };
    const named = { name: "web", namespace: "shop" };
    const releases = (name: string) =>
      extensionWith(name, [
        {
          maps: ["workloads"],
          kinds: [
            {
              ...release,
              lane: { before: deployment },
              relate: () => [
                { ref: { ...deployment, ...named }, label: "installs" },
                { ref: { ...configMap, ...named, name: "values" }, label: "configures", direction: "from" },
              ],
            },
            { ...configMap, lane: { before: release } },
          ] satisfies ResourceMapKind[],
        },
      ]);
    const template = { spec: { containers: [{ envFrom: [{ configMapRef: { name: "env" } }] }] } };

    objects.Service = [];
    objects.Deployment = [object(deployment, "web", { replicas: 0, template })];
    objects.Release = [object(release, "web")];
    objects.CronJob = [];
    await act(async () => {
      builder.allowKubeResource({ apiName: "pods", group: "" });
      builder.navigateWith(navigateToWorkloadsMapInjectable);
    });
    await rendered.findByTestId("resource-map-node-apps/Deployment/shop/web");

    const columns = () =>
      [...rendered.getByTestId("resource-map-frame-shop").querySelectorAll(".lane")].map((lane) => lane.textContent);

    expect(columns()).toEqual(["Deployment", "ConfigMap"]);

    await enable(releases("one"), releases("two"));
    await rendered.findByTestId("resource-map-node-/ConfigMap/shop/values");
    expect(columns()).toEqual(["ConfigMap", "Release", "Deployment", "ConfigMap"]);

    await disable(releases("one"), releases("two"));
    await waitFor(() => expect(columns()).toEqual(["Deployment", "ConfigMap"]));
  });

  it("add up when two extensions have the same kind", async () => {
    objects.Service.push(object(service, "api"));

    const others = extensionWith(
      "others",
      adding({
        ...gateway,
        relate: () => [{ ref: { ...service, name: "gone", namespace: "shop" } }],
        detailOf: () => "from others",
      }),
    );

    await enable(gateways, others);

    await waitFor(() => expect(rendered.getByTestId(webGateway)).toHaveAccessibleName("Gateway, web, from others"));
    expect(rendered.getAllByTestId(webGateway)).toHaveLength(1);
    expect(rendered.getByTestId("resource-map-node-/Service/shop/gone")).toHaveClass("missing");

    await disable(others);
    await waitFor(() => expect(rendered.getByTestId(webGateway)).toHaveAccessibleName("Gateway, web, from gateways"));
    expect(rendered.queryByTestId("resource-map-node-/Service/shop/gone")).not.toBeInTheDocument();
  });

  it("change nothing for a kind that the cluster does not have", async () => {
    Reflect.deleteProperty(objects, "Gateway");
    await enable(gateways);

    await waitFor(() => expect(kindsOf("network")).toEqual(["Gateway"]));
    expect(await rendered.findByTestId(webService)).toBeInTheDocument();
    expect(rendered.getByTestId("network-map-summary")).toHaveTextContent(/^1 object$/);
  });

  it("are left out with an error that says what is wrong, without the others of the extension", async () => {
    await enable(
      extensionWith("mixed", [
        { maps: ["netwrk"], kinds: [gateway] },
        ...adding(gateway),
        { maps: ["network"], kinds: [{ kind: "NoVersion" }] },
      ]),
    );
    await rendered.findByTestId(webGateway);

    expect(logError.mock.calls.map(([message]) => message)).toEqual([
      '[EXTENSIONS]: mixed: resourceMaps[0] is rejected: there is no map "netwrk", only "workloads", "network", "storage", "access-control"',
      '[EXTENSIONS]: mixed: resourceMaps[2] is rejected: kinds[0] has no "kind" or no "apiVersion"',
    ]);
  });

  it("are rejected whole when the field is not an array", async () => {
    await enable(extensionWith("wrong", adding(gateway)[0]), gateways);
    await rendered.findByTestId(webGateway);

    expect(logError.mock.calls.map(([message]) => message)).toEqual([
      "[EXTENSIONS]: wrong: resourceMaps is rejected: it is not an array but an object",
    ]);
    expect(kindsOf("network")).toEqual(["Gateway"]);
  });
});
