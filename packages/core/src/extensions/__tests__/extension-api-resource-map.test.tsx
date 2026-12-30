/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createCustomResourceStoreInjectable from "../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import apiManagerInjectable from "../../common/k8s-api/api-manager/manager.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../renderer/cluster-frame-context/for-namespaced-resources.injectable";
import showDetailsInjectable from "../../renderer/components/kube-detail-params/show-details.injectable";
import { ResourceMap as HostResourceMap } from "../../renderer/components/resource-map";
import { renderFor } from "../../renderer/components/test-utils/renderFor";
import { getDiForUnitTesting } from "../../renderer/getDiForUnitTesting";
import { Renderer } from "../extension-api";

import type { DiRender } from "../../renderer/components/test-utils/renderFor";

const release = { kind: "Release", apiVersion: "example.com/v1" };
const service = { kind: "Service", apiVersion: "v1" };

/** What the cluster has, by the kind. */
const objects = {
  Release: [
    new Renderer.K8sApi.KubeObject({
      ...release,
      metadata: { name: "web", namespace: "shop", uid: "release", resourceVersion: "1", selfLink: "/release/web" },
      spec: { version: "v7" },
    } as never),
  ],
  Service: [],
};

const storeOf = ({ kind }: { kind: "Release" | "Service" }) => ({
  api: { kind, apiVersionWithGroup: { Release: release, Service: service }[kind].apiVersion },
  items: objects[kind],
  contextItems: objects[kind],
  isLoaded: true,
  failedLoading: false,
  loadErrors: [],
});

// The map as an extension sees it: a component rendered from the kinds that the extension describes.
describe("Renderer.Component.ResourceMap", () => {
  const { ResourceMap } = Renderer.Component;
  const showDetails = vi.fn();
  let render: DiRender;

  const kinds: Renderer.Component.ResourceMapKind[] = [
    {
      ...release,
      shortName: "REL",
      relate: (object: Renderer.K8sApi.KubeObject) => [
        { ref: { ...service, name: object.getName(), namespace: object.getNs() }, label: "manages" },
      ],
      statusOf: () => ({ health: "ok", status: "Deployed" }),
      detailOf: ({ spec }) => spec.version,
    },
    service,
  ];
  const releaseNode = "resource-map-node-example.com/Release/shop/web";
  const serviceNode = "resource-map-node-/Service/shop/web";

  beforeEach(() => {
    const di = getDiForUnitTesting();

    showDetails.mockClear();
    // jsdom has no layout, and does not define it.
    Element.prototype.scrollTo = () => {};
    di.override(
      apiManagerInjectable,
      () =>
        ({
          getApiByKind: (kind: "Release" | "Service") => storeOf({ kind }).api,
          getStore: storeOf,
          lookupApiLink: () => "",
        }) as never,
    );
    di.override(createCustomResourceStoreInjectable, () => storeOf as never);
    di.override(
      clusterFrameContextForNamespacedResourcesInjectable,
      () => ({ hasSelectedAll: true, contextNamespaces: ["shop"] }) as never,
    );
    di.override(showDetailsInjectable, () => showDetails);
    render = renderFor(di);
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollTo");
  });

  it("is the map that the host renders", () => {
    expect(ResourceMap).toBe(HostResourceMap);
  });

  it("shows the objects of the kinds as cards, with what the extension says about them", () => {
    const result = render(<ResourceMap kinds={kinds} data-testid="releases" />);

    expect(result.getByTestId("releases")).toHaveClass("ResourceMap");
    expect(result.getByTestId("releases-summary")).toHaveTextContent(/^2 objects1 to check$/);
    expect(result.getByTestId(releaseNode)).toHaveAccessibleName("Release, web, Deployed, v7");
    expect(result.getByTestId(serviceNode)).toHaveAccessibleName("Service, web, Not found");
  });

  it("shows the given objects as beads, and does on a click what the extension asks for", () => {
    const [object] = objects.Release;
    const ref = { ...service, name: "web", namespace: "shop" };
    const result = render(
      <ResourceMap kinds={kinds} objects={[object, ref]} current={ref} height={300} onObjectClick="details" />,
    );

    expect(result.getByTestId(releaseNode)).toHaveTextContent(/^RELweb$/);
    expect(result.getByTestId(serviceNode)).toHaveAttribute("aria-current", "true");
    fireEvent.click(result.getByTestId(releaseNode));
    expect(showDetails).toHaveBeenCalledExactlyOnceWith("/release/web", false);
  });

  it("is declared without a type of its libraries, or of what the map is drawn from", () => {
    const declarationPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../../extensions/dist/extension-api.d.ts",
    );

    if (!existsSync(declarationPath)) {
      throw new Error(
        `The extension API declaration is not built. Run \`pnpm --filter @freelensapp/extensions build\` (or \`pnpm build\`) before this suite; expected ${declarationPath}`,
      );
    }

    const declaration = readFileSync(declarationPath, "utf8");

    expect(declaration).toContain("interface ResourceMapProps");
    expect(
      declaration.match(/@xyflow|d3-force|\b(GraphNode|GraphView|ResourceGraph|KindReaders|MapObjects)\b/g),
    ).toBeNull();
  });
});
