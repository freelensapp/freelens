/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The unit level of the extension contract. It loads the built bundle
// of `@freelensapp/fixture-extension` — an extension written the way a
// third-party extension is written, against the published
// `dist/extension-api.d.ts` and with its externals mapped onto
// `globalThis.FreelensExtensionApi` — and asserts the nine things that break
// silently and that a hand-written list of `toHaveProperty` calls cannot see:
//
//  1. instance identity of React: a hook in the extension's component only
//     works if the host's React is the one the bundle got off the global
//  2. instance identity of mobx: asserted directly, because nothing else here
//     can see it. Two copies of mobx 6 keep interoperating through the global
//     state they share on `globalThis`, so the host goes on reacting to the box
//     the extension mutates and every behavioural assertion below stays green
//     while the extension carries a duplicate. The reactivity is asserted all
//     the same — it is the statement of the contract — and from inside an
//     `autorun`, because an unobserved computed re-evaluates on every `.get()`
//     and would pass without tracking anything at all
//  3. the lifecycle: the declarative registration reaches the host only through
//     the registrators and `extension.register()`
//  4. `Common.Util.getAppVersion()`: the API namespace reaches the host's DI
//     container
//  5. `Renderer.K8sApi.detailsFor` and `menuItemFor`: the helpers the
//     declaration promises exist on the runtime namespace, and the model they
//     take, which narrows its `kind` and `apiVersion` with `declare`, keeps the
//     values its base class assigns
//  6. `customResources`: the host reads the group and plural of the model
//     class the bundle registers
//  7. `customResourceColumns`: the registration `Renderer.K8sApi.columnsFor`
//     builds in the bundle renders one printer column of the model's custom
//     resource with the extension's component and hides another, in the
//     host's details of the resource
//  8. `dockTabs`: `openDockTab` of the instance opens a tab in the dock of the
//     host, which renders the bundle's component with the params of the tab
//  9. `resourceMaps`: the kinds of the bundle reach the map of the section they
//     name, and `Renderer.Component.ResourceMap` draws an object with what the
//     functions of the bundle say about it
//
// The bundle is loaded through a file URL rather than a static import for two
// reasons: it throws while evaluating if the globals are not installed first
// (which is the contract, and so has to happen inside the test), and the
// specifier must not be resolved by TypeScript, which would type-check a build
// artifact.

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CustomResourceDefinition, KubeObject } from "@freelensapp/kube-object";
import { DiContextProvider } from "@ogre-tools/injectable-react";
import { act, fireEvent, render } from "@testing-library/react";
import * as Mobx from "mobx";
import { autorun, computed, observable, runInAction } from "mobx";
import * as MobxReact from "mobx-react";
import * as MonacoEditor from "monaco-editor";
import React from "react";
import * as ReactJsxRuntime from "react/jsx-runtime";
import ReactDom from "react-dom";
import directoryForUserDataInjectable from "../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import createCustomResourceStoreInjectable from "../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import apiManagerInjectable from "../../common/k8s-api/api-manager/manager.injectable";
import isFlatpakPackageInjectable from "../../common/vars/is-flatpak-package.injectable";
import { buildVersionInitializable } from "../../features/vars/build-version/common/token";
import clusterFrameContextForNamespacedResourcesInjectable from "../../renderer/cluster-frame-context/for-namespaced-resources.injectable";
import hostedClusterIdInjectable from "../../renderer/cluster-frame-context/hosted-cluster-id.injectable";
import { extensionCustomResourceInjectionToken } from "../../renderer/components/custom-resource-definitions/extension-custom-resource-injection-token";
import { CustomResourceDetails } from "../../renderer/components/custom-resources/details";
import { Dock } from "../../renderer/components/dock/dock";
import registeredResourceMapKindsInjectable from "../../renderer/components/resource-map/registered-kinds.injectable";
import statusBarItemsInjectable from "../../renderer/components/status-bar/status-bar-items.injectable";
import { renderFor } from "../../renderer/components/test-utils/renderFor";
import extensionShouldBeEnabledForClusterFrameInjectable from "../../renderer/extension-loader/extension-should-be-enabled-for-cluster-frame.injectable";
import { getDiForUnitTesting } from "../../renderer/getDiForUnitTesting";
import currentlyInClusterFrameInjectable from "../../renderer/routes/currently-in-cluster-frame.injectable";
import { installExtensionApiGlobals } from "../../test-utils/install-extension-api-globals";
import extensionInjectable from "../extension-loader/extension/extension.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { IObservableValue } from "mobx";

import type { ResourceMapKind } from "../../renderer/components/resource-map";
import type { StatusBarItems } from "../../renderer/components/status-bar/status-bar-items.injectable";
import type { InstalledExtension } from "../installed-extension";
import type { LensRendererExtension } from "../lens-renderer-extension";

interface FixtureBundle {
  default: new (extension: InstalledExtension) => LensRendererExtension & { openFixtureTab: (name: string) => string };
  FixtureStatusBarItem: React.ComponentType;
  FixtureExampleDetails: React.ComponentType;
  FixtureExampleMenuItem: React.ComponentType;
  FixtureExampleTitleColumn: React.ComponentType;
  FixtureExampleMap: React.ComponentType<{ object: KubeObject }>;
  fixtureMapKinds: ResourceMapKind[];
  FixtureExample: new (data: object) => { kind: string; apiVersion: string };
  activationRecord: IObservableValue<{ appVersion: string; probeHost: string } | undefined>;
  setStatusBarItemVisible: (value: boolean) => void;
  resolvedMobxObservable: typeof observable;
  resolvedReactUseState: typeof React.useState;
}

const fixtureBundlePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../fixture-extension/dist/renderer.js",
);

const EXTENSION_NAME = "freelens-fixture-extension";

const installedFixture: InstalledExtension = {
  id: EXTENSION_NAME,
  absolutePath: "/irrelevant",
  manifestPath: "/irrelevant/package.json",
  isManaged: true,
  isVerified: true,
  manifest: {
    name: EXTENSION_NAME,
    version: "2.0.0-0",
    renderer: "./dist/renderer.js",
    engines: { freelens: "^2.0.0" },
  },
  isCompatible: true,
  isEnabled: true,
};

const importFixtureBundle = async (): Promise<FixtureBundle> => {
  if (!existsSync(fixtureBundlePath)) {
    throw new Error(
      `The contract fixture is not built. Run \`pnpm --filter @freelensapp/fixture-extension build\` (or \`pnpm build\`) before this suite; expected ${fixtureBundlePath}`,
    );
  }

  return (await import(/* @vite-ignore */ pathToFileURL(fixtureBundlePath).href)) as FixtureBundle;
};

describe("extension contract, against the built fixture extension", () => {
  let di: DiContainer;
  let fixture: FixtureBundle;

  beforeEach(async () => {
    di = getDiForUnitTesting();
    di.override(buildVersionInitializable.stateToken, () => "1.2.3");
    di.override(isFlatpakPackageInjectable, () => false);
    // Reads `process.isMainFrame`, which only Electron defines; every renderer
    // extension instance injects it through `navigate-to-route`.
    di.override(currentlyInClusterFrameInjectable, () => false);
    di.override(directoryForUserDataInjectable, () => "/some-directory-for-user-data");
    // Whether an extension is enabled for the cluster of the frame resolves
    // from the active cluster, which this container has none of. The
    // registrations that apply in a cluster frame only, as the columns of a
    // custom resource do, are asserted as if the extension were enabled there.
    di.override(extensionShouldBeEnabledForClusterFrameInjectable, () => ({
      value: computed(() => true),
      pending: computed(() => false),
      invalidate: () => {},
    }));

    installExtensionApiGlobals();

    fixture = await importFixtureBundle();
    // The bundle is a singleton for the whole file, so its module state is
    // reset rather than recreated.
    fixture.setStatusBarItemVisible(true);
    runInAction(() => fixture.activationRecord.set(undefined));
  });

  it("evaluates only once the host has published its API on the global", () => {
    // The bundle reads `globalThis.FreelensExtensionApi` while it evaluates, so
    // it is the global — not an import — that the extension depends on.
    expect(Reflect.get(globalThis, "FreelensExtensionApi")).toMatchObject({
      Common: expect.any(Object),
      Renderer: expect.any(Object),
      React: expect.any(Object),
      Mobx: expect.any(Object),
    });
  });

  // The renderer half of the singleton contract: every module an
  // extension must share rather than bundle, published under the name the rule
  // derives from its module id, and being the host's *own* instance of it. The
  // last part is why these are `toBe` against this file's own imports rather
  // than a property list: a second resolution of the same specifier — a
  // `monaco-editor/esm/...` next to a `monaco-editor`, say — has every property
  // and none of the identity.
  it.each([
    ["React", React],
    ["ReactDom", ReactDom],
    ["ReactJsxRuntime", ReactJsxRuntime],
    ["Mobx", Mobx],
    ["MobxReact", MobxReact],
    ["MonacoEditor", MonacoEditor],
  ])("publishes the host's own instance of %s", (name, hostInstance) => {
    const published = Reflect.get(globalThis, "FreelensExtensionApi") as Record<string, unknown>;

    expect(published[name]).toBe(hostInstance);
  });

  it("publishes no singleton besides those", () => {
    // The host's DI library stays internal: the container is not shared with
    // extensions, so an extension that wants injection bundles its own copy.
    const published = Reflect.get(globalThis, "FreelensExtensionApi") as Record<string, unknown>;

    expect(Object.keys(published).sort()).toEqual([
      "Common",
      "Mobx",
      "MobxReact",
      "MonacoEditor",
      "React",
      "ReactDom",
      "ReactJsxRuntime",
      "Renderer",
    ]);
    expect(published).not.toHaveProperty("OgreToolsInjectable");
    expect(published).not.toHaveProperty("OgreToolsInjectableReact");
  });

  it("shares the host's singletons by identity, not by shape", () => {
    // What the *bundle* resolved, which is the end of the chain the assertions
    // above only start. For mobx this is the assertion that matters: two copies
    // of mobx 6 keep interoperating through the shared global state they both
    // write to `globalThis`, so a reaction fires either way and the behavioural
    // checks below stay green while the extension carries a duplicate.
    expect(fixture.resolvedMobxObservable).toBe(observable);
    expect(fixture.resolvedReactUseState).toBe(React.useState);
  });

  describe("when the extension is registered with the host", () => {
    let extension: InstanceType<FixtureBundle["default"]>;
    let statusBarItems: StatusBarItems;
    let disposeObserver: (() => void) | undefined;

    beforeEach(() => {
      extension = new fixture.default(installedFixture);

      const hostExtension = di.inject(extensionInjectable, extension);

      hostExtension.register();

      const computedStatusBarItems = di.inject(statusBarItemsInjectable);

      // Observed, not merely read: an unobserved mobx computed recomputes on
      // every `.get()`, which would make the reactivity assertion below pass
      // without anything having been tracked.
      disposeObserver = autorun(() => {
        statusBarItems = computedStatusBarItems.get();
      });
    });

    afterEach(() => {
      disposeObserver?.();
    });

    it("builds its detail and menu registrations with the helpers of Renderer.K8sApi", () => {
      // The helpers run in the extension's field initializers, through the
      // namespace the bundle read off the global, so a helper the declaration
      // promises and the runtime lacks fails the construction above.
      expect(extension.kubeObjectDetailItems).toEqual([
        {
          kind: "FixtureExample",
          apiVersions: ["fixture.freelens.app/v1alpha1"],
          components: { Details: fixture.FixtureExampleDetails },
        },
      ]);
      expect(extension.kubeObjectMenuItems).toEqual([
        {
          kind: "FixtureExample",
          apiVersions: ["fixture.freelens.app/v1alpha1"],
          components: { MenuItem: fixture.FixtureExampleMenuItem },
        },
      ]);
    });

    it("builds its column registration with the helper of Renderer.K8sApi", () => {
      expect(extension.customResourceColumns).toEqual([
        {
          kind: "FixtureExample",
          apiVersions: ["fixture.freelens.app/v1alpha1"],
          columns: { Title: { Render: fixture.FixtureExampleTitleColumn }, Active: { hidden: true } },
        },
      ]);
    });

    it("renders and hides the printer columns of its custom resource in the host's details", () => {
      const crd = new CustomResourceDefinition({
        apiVersion: "apiextensions.k8s.io/v1",
        kind: "CustomResourceDefinition",
        metadata: {
          name: "fixtureexamples.fixture.freelens.app",
          selfLink: "/apis/apiextensions.k8s.io/v1/customresourcedefinitions/fixtureexamples.fixture.freelens.app",
          uid: "fixtureexamples-uid",
          resourceVersion: "1",
        },
        spec: {
          group: "fixture.freelens.app",
          scope: "Namespaced",
          names: { kind: "FixtureExample", plural: "fixtureexamples", singular: "fixtureexample" },
          versions: [
            {
              name: "v1alpha1",
              served: true,
              storage: true,
              additionalPrinterColumns: [
                { name: "Title", jsonPath: ".spec.title", type: "string" },
                { name: "Active", jsonPath: ".spec.active", type: "boolean" },
              ],
            },
          ],
        },
      });
      const object = new KubeObject({
        apiVersion: "fixture.freelens.app/v1alpha1",
        kind: "FixtureExample",
        metadata: {
          name: "fixture",
          namespace: "default",
          selfLink: "/apis/fixture.freelens.app/v1alpha1/namespaces/default/fixtureexamples/fixture",
          uid: "fixture-uid",
          resourceVersion: "1",
        },
        spec: { title: "Some title", active: true },
      } as never);

      const result = renderFor(di)(<CustomResourceDetails crd={crd} object={object} />);

      // The extension's component, rendered on the host's React with the
      // object, the value and the column.
      expect(result.getByTestId("fixture-example-column")).toHaveTextContent("Title of fixture: Some title");
      expect(result.queryByText("Active")).not.toBeInTheDocument();
    });

    it("opens a tab in the dock with the params its content gets", () => {
      di.override(hostedClusterIdInjectable, () => "some-cluster-id");
      Element.prototype.scrollIntoView = vi.fn();

      const result = renderFor(di)(<Dock />);

      act(() => {
        extension.openFixtureTab("web-1");
      });

      expect(result.getByTestId("fixture-dock-tab")).toHaveTextContent("web-1");
    });

    it("adds its kind to the resource map of the section that it names", () => {
      const kindsOf = (section: "network" | "workloads") =>
        di.inject(registeredResourceMapKindsInjectable, section).get();

      expect(kindsOf("network")).toEqual(fixture.fixtureMapKinds);
      expect(kindsOf("workloads")).toEqual([]);
    });

    it("renders the resource map of the host, with what the extension says about an object", () => {
      const object = new KubeObject({
        apiVersion: "fixture.freelens.app/v1alpha1",
        kind: "FixtureExample",
        metadata: {
          name: "fixture",
          namespace: "default",
          selfLink: "/apis/fixture.freelens.app/v1alpha1/namespaces/default/fixtureexamples/fixture",
          uid: "fixture-uid",
          resourceVersion: "1",
        },
        spec: { title: "web", active: true },
      } as never);
      const apis = [
        { kind: "FixtureExample", apiVersionWithGroup: "fixture.freelens.app/v1alpha1", items: [object] },
        { kind: "Service", apiVersionWithGroup: "v1", items: [] },
      ];

      di.override(
        apiManagerInjectable,
        () => ({ getApiByKind: (kind: string) => apis.find((api) => api.kind === kind) }) as never,
      );
      di.override(
        createCustomResourceStoreInjectable,
        () => ((api: (typeof apis)[number]) => ({ api, items: api.items, isLoaded: true, loadErrors: [] })) as never,
      );
      di.override(clusterFrameContextForNamespacedResourcesInjectable, () => ({ hasSelectedAll: true }) as never);
      Element.prototype.scrollTo = vi.fn();

      const result = renderFor(di)(<fixture.FixtureExampleMap object={object} />);

      // The object is of the class of the host, and not of the extension's.
      expect(result.getByTestId("fixture-example-map")).toHaveClass("ResourceMap");
      expect(
        result.getByTestId("resource-map-node-fixture.freelens.app/FixtureExample/default/fixture"),
      ).toHaveAccessibleName("FixtureExample, fixture, Active");
      expect(result.getByTestId("resource-map-node-/Service/default/web")).toHaveAccessibleName(
        "Service, web, Not found",
      );
    });

    it("keeps the kind and apiVersion of a model that narrows them with declare", () => {
      // `declare` emits nothing. A plain field in its place would be defined
      // after the base constructor assigned the object's data, and reset both.
      const object = new fixture.FixtureExample({
        apiVersion: "fixture.freelens.app/v1alpha1",
        kind: "FixtureExample",
        metadata: {
          name: "fixture",
          namespace: "default",
          selfLink: "/apis/fixture.freelens.app/v1alpha1/namespaces/default/fixtureexamples/fixture",
        },
      });

      expect(object.kind).toBe("FixtureExample");
      expect(object.apiVersion).toBe("fixture.freelens.app/v1alpha1");
    });

    it("shows the extension's declarative registration in the host", () => {
      expect(statusBarItems.right.map((item) => item.origin)).toContain(EXTENSION_NAME);
    });

    it("registers its custom resources with the host, read from the model class", () => {
      const registered = di
        .injectMany(extensionCustomResourceInjectionToken)
        .map(({ group, plural, extensionName }) => ({ group, plural, extensionName }));

      expect(registered).toEqual([
        { group: "fixture.freelens.app", plural: "fixtureexamples", extensionName: EXTENSION_NAME },
      ]);
    });

    it("reacts to an observable the extension created, through the host's own mobx", () => {
      fixture.setStatusBarItemVisible(false);

      expect(statusBarItems.right.map((item) => item.origin)).not.toContain(EXTENSION_NAME);

      fixture.setStatusBarItemVisible(true);

      expect(statusBarItems.right.map((item) => item.origin)).toContain(EXTENSION_NAME);
    });

    it("renders the extension's component, hooks included, on the host's React", () => {
      const registered = statusBarItems.right.find((item) => item.origin === EXTENSION_NAME);

      expect(registered).toBeDefined();

      // Two React instances make every hook in this component throw
      // "invalid hook call" right here. The host wraps the component in an
      // error boundary, which reads the history of the window from the
      // host's container, so it renders in the context of the container.
      const result = render(
        React.createElement(
          DiContextProvider,
          { value: di },
          React.createElement(registered?.component ?? (() => null)),
        ),
      );
      const item = result.getByTestId("fixture-status-bar-item");

      expect(item).toHaveTextContent("fixture:0");

      fireEvent.click(item);

      expect(item).toHaveTextContent("fixture:1");
    });

    describe("when the extension is activated", () => {
      let recorded: (unknown | undefined)[];

      beforeEach(async () => {
        recorded = [];

        // The host reacting to an observable the extension owns. This is the
        // statement of the contract, not a detector of its breach: as above, it
        // keeps firing even when the extension carries its own mobx, so only
        // the identity assertion catches that.
        const dispose = autorun(() => recorded.push(fixture.activationRecord.get()));

        await extension.activate();
        dispose();
      });

      it("reaches the host's DI container through Common.Util", () => {
        expect(fixture.activationRecord.get()).toEqual({ appVersion: "1.2.3", probeHost: "fixture.invalid" });
      });

      it("notifies the host of the change it made to its own observable", () => {
        expect(recorded).toEqual([undefined, { appVersion: "1.2.3", probeHost: "fixture.invalid" }]);
      });
    });
  });
});
