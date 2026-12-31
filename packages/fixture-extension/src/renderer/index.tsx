/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The renderer entrypoint of the in-repo contract fixture. It is written the
// way a third-party extension is written — the only import that reaches into
// Freelens is `@freelensapp/extensions`, and it is compiled against the built
// `dist/extension-api.d.ts` rather than the workspace source — and it is kept
// to the nine things that break silently:
//
//  1. a component with a hook, which throws "invalid hook call" under two Reacts
//  2. an observable the host has to react to, which fails *without* an error
//     under two mobx instances
//  3. one declarative registration, which only appears if the registrators and
//     the extension lifecycle both work
//  4. one `Common.Util.getAppVersion()` call, which only answers if the host's
//     DI container is reachable through the API namespace
//  5. one detail and one menu registration made with `Renderer.K8sApi.detailsFor`
//     and `menuItemFor` for a model that narrows its `kind` and `apiVersion`,
//     which only construct if the helpers exist at runtime as the declaration
//     says they do; the pairings the helpers must reject are in
//     `./registration-pairings.ts`
//  6. one `customResources` registration of the same model, which only reaches
//     the host if its registrator can read the class's `crd` off the bundle
//  7. one `customResourceColumns` registration of the same model made with
//     `Renderer.K8sApi.columnsFor`, which renders one printer column and
//     hides another in the host's details of the resource
//  8. one `dockTabs` registration, whose tab the extension opens with
//     `openDockTab` and whose content gets the params saved with the tab
//  9. one `resourceMaps` registration of the same model, and the map of the
//     host rendered with the same kinds in the details of an object
//
// Everything here is asserted from
// `packages/core/src/extensions/__tests__/fixture-extension.test.tsx`.

import { Common, Renderer } from "@freelensapp/extensions";
import { computed, observable, runInAction } from "mobx";
import { Component, useCallback, useMemo, useState } from "react";
import { getProbeHost } from "../common/host-info";
import { FixtureExample } from "./fixture-example";

/**
 * The host-provided singletons this bundle actually resolved, so the harness can
 * compare them by identity with what the host published.
 *
 * A behavioural check alone is not enough for mobx: two copies of mobx still
 * interoperate through the shared global state they both write to
 * `globalThis`, so a reaction can keep firing while the extension carries its
 * own duplicate — which is the failure the identity comparison catches and the
 * reactivity assertion does not. React has no such fallback: a second copy
 * throws "invalid hook call" the first time the host renders the component
 * below.
 *
 * `FixtureExample`, the model the registrations below take, is exported with
 * them so the harness can construct one from the bundle and see that its
 * narrowed `kind` and `apiVersion` emit no field.
 *
 * No extension would export these. This one is a fixture for the contract, and
 * this is the contract.
 */
export { observable as resolvedMobxObservable } from "mobx";
export { useState as resolvedReactUseState } from "react";
export { FixtureExample };

/**
 * Drives the `visible` flag of the registration below.
 *
 * Created by this bundle, with the mobx the host published on the global, and
 * read by the host's own `status-bar-items` computed. If the two ever stop
 * being the same mobx, nothing throws — the host's computed simply stops
 * tracking this box and never invalidates.
 */
const statusBarItemIsVisible = observable.box(true);

/** The only way this bundle mutates the box, so the mutation goes through the fixture's mobx. */
export const setStatusBarItemVisible = (value: boolean) => {
  runInAction(() => {
    statusBarItemIsVisible.set(value);
  });
};

/** What `onActivate` recorded, observable so a host reaction can await it. */
export const activationRecord = observable.box<{ appVersion: string; probeHost: string } | undefined>(undefined);

/**
 * A component with hooks. Under two React instances every hook here throws
 * "invalid hook call" the moment the host renders the status bar.
 */
export const FixtureStatusBarItem = () => {
  const [clicks, setClicks] = useState(0);
  const label = useMemo(() => `fixture:${clicks}`, [clicks]);
  const onClick = useCallback(() => {
    setClicks((previous) => previous + 1);
  }, []);

  return (
    <button data-testid="fixture-status-bar-item" onClick={onClick} type="button">
      {label}
    </button>
  );
};

/**
 * A details component typed for `FixtureExample`, in the function-component
 * form. The registration below ties it to the class; registered for another
 * kind, or another version of the kind, it does not compile.
 */
export const FixtureExampleDetails = ({ object }: Renderer.Component.KubeObjectDetailsProps<FixtureExample>) => (
  <span data-testid="fixture-example-details">{object.spec.title ?? object.getName()}</span>
);

/** A menu item typed for `FixtureExample`, in the class-component form. */
export class FixtureExampleMenuItem extends Component<Common.Types.KubeObjectMenuItemProps<FixtureExample>> {
  render() {
    return <span data-testid="fixture-example-menu-item">{this.props.object.getName()}</span>;
  }
}

/**
 * A printer column of `FixtureExample`, typed for the class: registered with
 * `columnsFor` for another kind, or another version of the kind, it does not
 * compile.
 */
export const FixtureExampleTitleColumn = ({
  object,
  value,
  column,
}: Common.Types.CustomResourceColumnProps<FixtureExample>) => (
  <span data-testid="fixture-example-column">{`${column.name} of ${object.getName()}: ${String(value)}`}</span>
);

/**
 * What a resource map cannot know about a `FixtureExample` by itself. The
 * functions are typed for the class, and use only its fields: the objects need
 * not be instances of it.
 */
export const fixtureMapKinds: Renderer.Component.ResourceMapKind[] = [
  {
    kind: FixtureExample.kind,
    apiVersion: FixtureExample.crd.apiVersions[0],
    shortName: "FIX",
    lane: { before: { kind: "Service", apiVersion: "v1" } },
    relate: ({ spec, metadata }: FixtureExample) => [
      {
        ref: { kind: "Service", apiVersion: "v1", name: spec.title ?? metadata.name, namespace: metadata.namespace },
        label: "routes to",
      },
    ],
    statusOf: ({ spec }: FixtureExample) =>
      spec.active ? { health: "ok", status: "Active" } : { health: "unknown", status: "Inactive" },
  },
];

/** The map of the host around an object, with the kinds of the extension. */
export const FixtureExampleMap = ({ object }: Renderer.Component.KubeObjectDetailsProps<FixtureExample>) => (
  <Renderer.Component.ResourceMap
    kinds={[...fixtureMapKinds, { kind: "Service", apiVersion: "v1" }]}
    objects={[object]}
    current={object}
    expand="related"
    data-testid="fixture-example-map"
  />
);

/** The content of a dock tab, which reads the params it was opened with. */
export const FixtureDockTabContent = ({ params }: Common.Types.DockTabContentProps) => (
  <span data-testid="fixture-dock-tab">{String(params.name)}</span>
);

export default class FixtureRendererExtension extends Renderer.LensExtension {
  /**
   * The declarative registration. It reaches the host only through the
   * registrator for this field plus `extension.register()`, so its presence in
   * `status-bar-items` is a statement about the lifecycle, not about this array.
   */
  statusBarItems: Common.Types.StatusBarRegistration[] = [
    {
      components: {
        Item: FixtureStatusBarItem,
        position: "right",
      },
      visible: computed(() => statusBarItemIsVisible.get()),
    },
  ];

  /** `kind` and `apiVersions` come from the class, which the component is checked against. */
  kubeObjectDetailItems = [Renderer.K8sApi.detailsFor(FixtureExample, { Details: FixtureExampleDetails })];

  kubeObjectMenuItems = [Renderer.K8sApi.menuItemFor(FixtureExample, { MenuItem: FixtureExampleMenuItem })];

  /** The host reads the group and plural from the class's `crd`. */
  customResources = [FixtureExample];

  /** The `Title` printer column rendered by the extension, the `Active` one hidden. */
  customResourceColumns = [
    Renderer.K8sApi.columnsFor(FixtureExample, {
      columns: { Title: { Render: FixtureExampleTitleColumn }, Active: { hidden: true } },
    }),
  ];

  /** The kind on the map of the Network section, before the Services. */
  resourceMaps: Common.Types.ResourceMapRegistration[] = [{ maps: ["network"], kinds: fixtureMapKinds }];

  dockTabs: Common.Types.DockTabRegistration[] = [
    { id: "fixture", title: "Fixture", components: { Content: FixtureDockTabContent } },
  ];

  openFixtureTab(name: string) {
    return this.openDockTab("fixture", { params: { name } });
  }

  /** `getProbeHost` lives in `src/common/`, so the renderer bundle carries code shared with main. */
  protected onActivate(): void {
    runInAction(() => {
      activationRecord.set({
        appVersion: Common.Util.getAppVersion(),
        probeHost: getProbeHost(),
      });
    });
  }
}
