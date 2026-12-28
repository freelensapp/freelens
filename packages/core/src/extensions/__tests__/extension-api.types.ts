/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The type half of the extension-API surface check, and the half that has
// actually caught things.
//
// `./extension-api.test.ts` enumerates runtime *values* with `Object.keys`, so
// it cannot see a type at all. That blind spot is not hypothetical: a namespace
// may re-export a symbol as a value without re-exporting it as a type, which
// leaves it callable but not nameable in a signature — the #2365 class of
// defect, which cost `SecurityContext` the whole v2 line while every test
// passed, and which #2475 could have reintroduced with `KubeObjectStatus`.
//
// Naming a type **is** the assertion here. If a type stops being reachable
// through its namespace, this file stops compiling, and `pnpm type:check`
// already compiles it — there is no runner, no vitest typecheck mode and no
// tool behind this beyond the compiler the repository runs anyway. The file is
// never run and is imported by nothing; `knip.jsonc` lists it as an entry for
// that reason.
//
// It is the in-repo, source-level check. Its complement is
// `packages/fixture-extension/src/common/contract-types.ts`, which makes the
// same kind of assertion against the *built* `dist/extension-api.d.ts` — the
// artifact an author actually resolves — and so needs a build to run.
//
// The selection matches the anchors in `./extension-api.test.ts`: the types the
// two published extensions name in their own signatures, plus the three that
// were the bugs. It is deliberately not an enumeration; see the header of that
// file for why the exhaustive version was removed.

import type { ComponentClass, FunctionComponent } from "react";

import type { Common, Main, Renderer } from "../extension-api";

type Holds<T extends true> = T;

// --- Common ------------------------------------------------------------------

export type CommonManifest = Common.LensExtensionManifest;
export type CommonPackageJson = Common.PackageJson;
export type CommonLogger = Common.Logger;
export type CommonInstalledExtension = Common.InstalledExtension;
export type CommonCluster = Common.Catalog.KubernetesCluster;
export type CommonCatalogEntity = Common.Catalog.CatalogEntity;
export type CommonClusterConnectionStatus = Common.Clusters.ClusterConnectionStatus;
export type CommonExtensionCredentials = Common.ExtensionCredentials;
// What `forExtension` returns is the exported type, so that an extension can
// name the field it keeps the result in.
export type CommonCredentialsForExtensionReturnsTheExportedType = Holds<
  ReturnType<typeof Common.Credentials.forExtension> extends Common.ExtensionCredentials ? true : false
>;

// `Common.Types` contributes nothing at runtime, so these are reachable from
// here and from nowhere else. `KubeObjectMenuItemProps` is the one the fluxcd
// extension names in every menu item it contributes.
export type CommonKubeObjectMenuItemProps = Common.Types.KubeObjectMenuItemProps;
export type CommonStatusBarRegistration = Common.Types.StatusBarRegistration;
export type CommonPageRegistration = Common.Types.PageRegistration;
export type CommonAppPreferenceRegistration = Common.Types.AppPreferenceRegistration;
export type CommonCustomResourceRegistration = Common.Types.CustomResourceRegistration;
export type CommonCustomResourceColumnsRegistration = Common.Types.CustomResourceColumnsRegistration;
export type CommonCustomResourceColumn = Common.Types.CustomResourceColumn;
export type CommonCustomResourceColumnProps = Common.Types.CustomResourceColumnProps;
export type CommonDockTabRegistration = Common.Types.DockTabRegistration;
export type CommonDockTabComponents = Common.Types.DockTabComponents;
export type CommonDockTabContentProps = Common.Types.DockTabContentProps;
export type CommonDockTabIconProps = Common.Types.DockTabIconProps;
export type CommonExtensionDockTab = Common.Types.ExtensionDockTab;
export type CommonResourceMapRegistration = Common.Types.ResourceMapRegistration;
export type CommonResourceMapSection = Common.Types.ResourceMapSection;
export type CommonOpenDockTabOptions = Common.Types.OpenDockTabOptions;
export type CommonNotifyDockTabOptions = Common.Types.NotifyDockTabOptions;
export type CommonDockTabNotificationLevel = Common.Types.DockTabNotificationLevel;
// The helper types the signatures of the API are written in.
export type CommonJsonObject = Common.Types.JsonObject;
export type CommonJsonValue = Common.Types.JsonValue;
export type CommonPartialDeep = Common.Types.PartialDeep<Renderer.K8sApi.Pod, { recurseIntoArrays: true }>;
export type CommonReadonlyDeep = Common.Types.ReadonlyDeep<Renderer.K8sApi.Pod>;
export type CommonRequireAtLeastOne = Common.Types.RequireAtLeastOne<{ first?: string; second?: number }>;
export type CommonRequireExactlyOne = Common.Types.RequireExactlyOne<{ first: string; second: number }>;
export type CommonSetRequired = Common.Types.SetRequired<{ optional?: string }, "optional">;
export type CommonValueOf = Common.Types.ValueOf<{ first: string; second: number }>;

// --- Main --------------------------------------------------------------------

export type MainExtension = Main.LensExtension;
export type MainFetch = typeof Main.Util.fetch;
// The standard `fetch`, so that a bundled library's `fetch` option takes it
// without an assertion (C12).
export type MainFetchIsTheStandardOne = Holds<MainFetch extends typeof globalThis.fetch ? true : false>;
export type MainNavigate = typeof Main.Navigation.navigate;
export type MainPowerEventListener = Main.Power.PowerEventListener;
export type MainShellGetEnvironment = typeof Main.Shell.getEnvironment;
export type MainShellKubectlDownloadOptions = Main.Shell.KubectlDownloadOptions;
export type MainKubeObject = Main.K8sApi.KubeObject;
export type MainKubeObjectStore = Main.K8sApi.KubeObjectStore<Main.K8sApi.KubeObject>;

// The three #2365 closed, named through `Main` as well as `Renderer` because
// the two namespaces re-export separately and only one of them was ever wrong.
export type MainSecurityContext = Main.K8sApi.SecurityContext;
export type MainKubeApiOptions = Main.K8sApi.KubeApiOptions<Main.K8sApi.KubeObject>;
export type MainKubeObjectStoreOptions = Main.K8sApi.KubeObjectStoreOptions;

// Added to `Main.K8sApi` by #2475 with nothing to show it. The name is shared
// by two types; this is the extension-facing status registration shape, the one
// that kept the bare name (see C5).
export type MainKubeObjectStatus = Main.K8sApi.KubeObjectStatus;

// --- Renderer ----------------------------------------------------------------

export type RendererExtension = Renderer.LensExtension;
// The renderer's HTTP client is its global `fetch` (C12).
// @ts-expect-error `Renderer.Util` has no `fetch`
export type RendererFetch = typeof Renderer.Util.fetch;
export type RendererNavigate = typeof Renderer.Navigation.navigate;
export type RendererDetailsUrl = typeof Renderer.Navigation.getDetailsUrl;
export type RendererActiveTheme = typeof Renderer.Theme.activeTheme;

// The prop types the published extensions write out by hand. A component whose
// props stop being nameable is unusable in a typed extension even though the
// component itself is still exported.
export type RendererKubeObjectDetailsProps = Renderer.Component.KubeObjectDetailsProps<Renderer.K8sApi.KubeObject>;
export type RendererKubeObjectMenuProps = Renderer.Component.KubeObjectMenuProps<Renderer.K8sApi.KubeObject>;
export type RendererIconProps = Renderer.Component.IconProps;
export type RendererTableOrderBy = Renderer.Component.TableOrderBy;
export type RendererPieChartData = Renderer.Component.PieChartData;
export type RendererSecretCertificatesProps = Renderer.Component.SecretCertificatesProps;

// The copy controls of the details views, whose props name what they copy.
export type RendererCopyToClipboardIconProps = Renderer.Component.CopyToClipboardIconProps;
export type RendererCopyableMonacoEditorProps = Renderer.Component.CopyableMonacoEditorProps;
export type RendererCopyableInputProps = Renderer.Component.CopyableInputProps;
export type RendererCopyToClipboardIconTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.CopyToClipboardIcon>[0] extends RendererCopyToClipboardIconProps ? true : false
>;
export type RendererCopyableMonacoEditorTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.CopyableMonacoEditor>[0] extends RendererCopyableMonacoEditorProps ? true : false
>;
export type RendererCopyableInputTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.CopyableInput>[0] extends RendererCopyableInputProps ? true : false
>;

// The badge of an image, and the status of a container that gives the digest
// of an image volume.
export type RendererImageReferenceProps = Renderer.Component.ImageReferenceProps;
export type RendererImageReferenceTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.ImageReference>[0] extends RendererImageReferenceProps ? true : false
>;
export type K8sApiImageVolumeDigest = Holds<
  NonNullable<
    NonNullable<NonNullable<Renderer.K8sApi.PodContainerStatus["volumeMounts"]>[number]["volumeStatus"]>["image"]
  >["imageRef"] extends string
    ? true
    : false
>;

// The generic components the host's views are built from. The enums of the
// resizing anchor and its class are values and types alike, so they are named
// as types here; the function components are values only, and their props
// types only.
export type RendererErrorBoundaryProps = Renderer.Component.ErrorBoundaryProps;
export type RendererAnimateProps = Renderer.Component.AnimateProps;
export type RendererAnimateName = Renderer.Component.AnimateName;
export type RendererResizingAnchorProps = Renderer.Component.ResizingAnchorProps;
export type RendererResizingAnchor = Renderer.Component.ResizingAnchor;
export type RendererResizeDirection = Renderer.Component.ResizeDirection;
export type RendererResizeSide = Renderer.Component.ResizeSide;
export type RendererResizeGrowthDirection = Renderer.Component.ResizeGrowthDirection;
export type RendererColorSwatchProps = Renderer.Component.ColorSwatchProps;
export type RendererColorSwatchGroupProps = Renderer.Component.ColorSwatchGroupProps;
export type RendererCustomColorSwatchProps = Renderer.Component.CustomColorSwatchProps;
export type RendererOrderableListProps = Renderer.Component.OrderableListProps;
export type RendererOrderableItemProps = Renderer.Component.OrderableItemProps;
export type RendererVirtualListProps = Renderer.Component.VirtualListProps<string>;
export type RendererVirtualListRef = Renderer.Component.VirtualListRef;
export type RendererVirtualListAlign = Renderer.Component.VirtualListAlign;
export type RendererErrorBoundaryTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.ErrorBoundary>[0] extends RendererErrorBoundaryProps ? true : false
>;
export type RendererAnimateTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.Animate>[0] extends RendererAnimateProps ? true : false
>;
export type RendererResizingAnchorTakesItsProps = Holds<
  ConstructorParameters<typeof Renderer.Component.ResizingAnchor>[0] extends RendererResizingAnchorProps ? true : false
>;
export type RendererColorSwatchTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.ColorSwatch>[0] extends RendererColorSwatchProps ? true : false
>;
export type RendererColorSwatchGroupTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.ColorSwatchGroup>[0] extends RendererColorSwatchGroupProps ? true : false
>;
export type RendererCustomColorSwatchTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.CustomColorSwatch>[0] extends RendererCustomColorSwatchProps ? true : false
>;
export type RendererOrderableListTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.OrderableList>[0] extends RendererOrderableListProps ? true : false
>;
export type RendererOrderableItemTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.OrderableItem>[0] extends RendererOrderableItemProps ? true : false
>;
export type RendererVirtualListTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.VirtualList<string>>[0] extends RendererVirtualListProps ? true : false
>;
// What the ref scrolls with is the API's own type, not one of the library
// that virtualizes the list.
export type RendererVirtualListRefTakesItsAlign = Holds<
  Parameters<RendererVirtualListRef["scrollToItem"]>[1] extends RendererVirtualListAlign ? true : false
>;

// The card the host draws its cards on, the overview cards, the status chart and
// their props, the contract of their own that both overviews of the host render
// with, and the preference that chooses between the cards and the charts.
export type RendererCardProps = Renderer.Component.CardProps;
export type RendererCardTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.Card>[0] extends RendererCardProps ? true : false
>;
export type RendererCapacityCardProps = Renderer.Component.CapacityCardProps;
export type RendererCapacityCardLabels = Renderer.Component.CapacityCardLabels;
export type RendererStatusCardProps = Renderer.Component.StatusCardProps;
export type RendererStatusCardStatus = Renderer.Component.StatusCardStatus;
export type RendererStatusCardTone = Renderer.Component.StatusCardTone;
export type RendererCapacityCardTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.CapacityCard>[0] extends RendererCapacityCardProps ? true : false
>;
export type RendererStatusCardTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.StatusCard>[0] extends RendererStatusCardProps ? true : false
>;
// The status chart takes the props of the status card, so that the same data
// renders as either, and the two props grow together.
export type RendererStatusChartProps = Renderer.Component.StatusChartProps;
export type RendererStatusChartPropsAreStatusCardProps = Holds<
  RendererStatusChartProps extends RendererStatusCardProps
    ? RendererStatusCardProps extends RendererStatusChartProps
      ? true
      : false
    : false
>;
export type RendererStatusChartTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.StatusChart>[0] extends RendererStatusChartProps
    ? RendererStatusChartProps extends Parameters<typeof Renderer.Component.StatusChart>[0]
      ? true
      : false
    : false
>;
export type CommonOverviewStyleIsCardsOrCharts = Holds<
  ReturnType<typeof Common.App.Preferences.getOverviewStyle> extends "cards" | "charts"
    ? "cards" | "charts" extends ReturnType<typeof Common.App.Preferences.getOverviewStyle>
      ? true
      : false
    : false
>;

// The resource map: the component, and every type that its props are written in.
export type RendererResourceMapProps = Renderer.Component.ResourceMapProps;
export type RendererResourceMapKind = Renderer.Component.ResourceMapKind;
export type RendererResourceMapKindRef = Renderer.Component.ResourceMapKindRef;
export type RendererResourceMapObjectRef = Renderer.Component.ResourceMapObjectRef;
export type RendererResourceMapRelated = Renderer.Component.ResourceMapRelated;
export type RendererResourceMapStatus = Renderer.Component.ResourceMapStatus;
export type RendererResourceMapScope = Renderer.Component.ResourceMapScope;
export type RendererResourceMapExpected = Renderer.Component.ResourceMapExpected;
export type RendererResourceMapExpectations = Renderer.Component.ResourceMapExpectations;
export type RendererResourceMapLane = Renderer.Component.ResourceMapLane;
export type RendererResourceMapLanePlace = Renderer.Component.ResourceMapLanePlace;
export type RendererResourceMapGroupBy = Renderer.Component.ResourceMapGroupBy;
export type RendererResourceMapStyle = Renderer.Component.ResourceMapStyle;
export type RendererResourceMapExpand = Renderer.Component.ResourceMapExpand;
export type RendererResourceMapObjectClick = Renderer.Component.ResourceMapObjectClick;
export type RendererResourceMapTakesItsProps = Holds<
  Parameters<typeof Renderer.Component.ResourceMap>[0] extends RendererResourceMapProps
    ? RendererResourceMapProps extends Parameters<typeof Renderer.Component.ResourceMap>[0]
      ? true
      : false
    : false
>;

// The custom-resource vocabulary: both published extensions declare their CRDs
// with these four and register the result with `apiManager`.
export type RendererKubeObjectMetadata = Renderer.K8sApi.KubeObjectMetadata;
export type RendererLensExtensionKubeObject = Renderer.K8sApi.LensExtensionKubeObject;
export type RendererLensExtensionKubeObjectCRD = Renderer.K8sApi.LensExtensionKubeObjectCRD;
export type RendererKubeApi = Renderer.K8sApi.KubeApi<Renderer.K8sApi.KubeObject>;

export type RendererSecurityContext = Renderer.K8sApi.SecurityContext;
export type RendererKubeApiOptions = Renderer.K8sApi.KubeApiOptions<Renderer.K8sApi.KubeObject>;
export type RendererKubeObjectStoreOptions = Renderer.K8sApi.KubeObjectStoreOptions;

// `ServicePort` is the return type of `Service.getPorts()`, so it is not
// withdrawable even in a major (C5).
export type RendererServicePort = Renderer.K8sApi.ServicePort;

// A namespace has to work in a signature, not only as an alias — that is how an
// author reaches it. A declared function is enough to require it.
export declare function describeContract(
  extension: RendererExtension,
  manifest: CommonManifest,
  props: RendererKubeObjectDetailsProps,
): CommonStatusBarRegistration;

// `detailsFor` and `menuItemFor` tie the component to the model class they are
// given, which the plain registrations cannot. Every `@ts-expect-error` below
// is a pairing that must not compile; a helper that accepts it leaves the
// directive unused, which fails the check. The function is never called: only
// its body's types matter.
declare const detailsFor: typeof Renderer.K8sApi.detailsFor;
declare const menuItemFor: typeof Renderer.K8sApi.menuItemFor;
declare const Pod: typeof Renderer.K8sApi.Pod;
declare const Deployment: typeof Renderer.K8sApi.Deployment;
declare const PodDetails: FunctionComponent<Renderer.Component.KubeObjectDetailsProps<Renderer.K8sApi.Pod>>;
declare const PodDetailsClass: ComponentClass<Renderer.Component.KubeObjectDetailsProps<Renderer.K8sApi.Pod>>;
declare const PodMenuItem: FunctionComponent<Common.Types.KubeObjectMenuItemProps<Renderer.K8sApi.Pod>>;
declare const PodMenuItemClass: ComponentClass<Common.Types.KubeObjectMenuItemProps<Renderer.K8sApi.Pod>>;

export function checkRegistrationHelpers(extension: RendererExtension) {
  extension.kubeObjectDetailItems = [
    detailsFor(Pod, { Details: PodDetails }),
    detailsFor(Pod, { Details: PodDetailsClass, apiVersions: ["v1"], priority: 10 }),
    // @ts-expect-error a function component written for `Pod`, registered for `Deployment`
    detailsFor(Deployment, { Details: PodDetails }),
    // @ts-expect-error a class component written for `Pod`, registered for `Deployment`
    detailsFor(Deployment, { Details: PodDetailsClass }),
  ];
  extension.kubeObjectMenuItems = [
    menuItemFor(Pod, { MenuItem: PodMenuItem }),
    menuItemFor(Pod, { MenuItem: PodMenuItemClass, apiVersions: ["v1"] }),
    // @ts-expect-error a function component written for `Pod`, registered for `Deployment`
    menuItemFor(Deployment, { MenuItem: PodMenuItem }),
    // @ts-expect-error a class component written for `Pod`, registered for `Deployment`
    menuItemFor(Deployment, { MenuItem: PodMenuItemClass }),
  ];
}

// Two versions of one kind whose specs differ only in optional fields, as
// per-version classes usually do. Their specs are assignable to each other, so
// without the literal `kind` and `apiVersion` below a component of one version
// would compile against the class of the other; nothing here relies on that.
// With them, the swapped pairings must fail. `LensExtensionKubeObject` is a
// declared value because the namespaces are imported as types only.
declare const LensExtensionKubeObject: typeof Renderer.K8sApi.LensExtensionKubeObject;

interface ExampleSpecV1alpha1 {
  title?: string;
  active?: boolean;
}

interface ExampleSpecV1alpha2 {
  title?: string;
  suspended?: boolean;
}

class ExampleV1alpha1 extends LensExtensionKubeObject<
  Renderer.K8sApi.NamespaceScopedMetadata,
  unknown,
  ExampleSpecV1alpha1
> {
  declare kind: "Example";
  declare apiVersion: "example.freelens.app/v1alpha1";

  static readonly kind = "Example";
  static readonly crd = { apiVersions: ["example.freelens.app/v1alpha1"], plural: "examples", singular: "example" };
}

class ExampleV1alpha2 extends LensExtensionKubeObject<
  Renderer.K8sApi.NamespaceScopedMetadata,
  unknown,
  ExampleSpecV1alpha2
> {
  declare kind: "Example";
  declare apiVersion: "example.freelens.app/v1alpha2";

  static readonly kind = "Example";
  static readonly crd = { apiVersions: ["example.freelens.app/v1alpha2"], plural: "examples", singular: "example" };
}

declare const ExampleV1alpha1Details: FunctionComponent<Renderer.Component.KubeObjectDetailsProps<ExampleV1alpha1>>;
declare const ExampleV1alpha2DetailsClass: ComponentClass<Renderer.Component.KubeObjectDetailsProps<ExampleV1alpha2>>;
declare const ExampleV1alpha1MenuItem: FunctionComponent<Common.Types.KubeObjectMenuItemProps<ExampleV1alpha1>>;
declare const ExampleV1alpha2MenuItemClass: ComponentClass<Common.Types.KubeObjectMenuItemProps<ExampleV1alpha2>>;

export function checkNarrowedVersions(extension: RendererExtension) {
  extension.kubeObjectDetailItems = [
    detailsFor(ExampleV1alpha1, { Details: ExampleV1alpha1Details }),
    detailsFor(ExampleV1alpha2, { Details: ExampleV1alpha2DetailsClass }),
    // @ts-expect-error a function component written for `v1alpha1`, registered for `v1alpha2`
    detailsFor(ExampleV1alpha2, { Details: ExampleV1alpha1Details }),
    // @ts-expect-error a class component written for `v1alpha2`, registered for `v1alpha1`
    detailsFor(ExampleV1alpha1, { Details: ExampleV1alpha2DetailsClass }),
  ];
  extension.kubeObjectMenuItems = [
    menuItemFor(ExampleV1alpha1, { MenuItem: ExampleV1alpha1MenuItem }),
    menuItemFor(ExampleV1alpha2, { MenuItem: ExampleV1alpha2MenuItemClass }),
    // @ts-expect-error a function component written for `v1alpha1`, registered for `v1alpha2`
    menuItemFor(ExampleV1alpha2, { MenuItem: ExampleV1alpha1MenuItem }),
    // @ts-expect-error a class component written for `v1alpha2`, registered for `v1alpha1`
    menuItemFor(ExampleV1alpha1, { MenuItem: ExampleV1alpha2MenuItemClass }),
  ];
}

// `customResources` takes the model classes themselves, not a description of
// them, so the host can read their statics.
export function checkCustomResources(extension: RendererExtension) {
  extension.customResources = [ExampleV1alpha1, ExampleV1alpha2];
  // @ts-expect-error a registration is the class, not its `crd`
  extension.customResources = [ExampleV1alpha1.crd];
}

// `columnsFor` ties each `Render` to the model class as `detailsFor` ties
// `Details`, and an entry is either `Render` or `hidden: true`, never both.
declare const columnsFor: typeof Renderer.K8sApi.columnsFor;
declare const PodColumn: FunctionComponent<Common.Types.CustomResourceColumnProps<Renderer.K8sApi.Pod>>;
declare const ExampleV1alpha1Column: FunctionComponent<Common.Types.CustomResourceColumnProps<ExampleV1alpha1>>;
declare const ExampleV1alpha2ColumnClass: ComponentClass<Common.Types.CustomResourceColumnProps<ExampleV1alpha2>>;

export function checkCustomResourceColumns(extension: RendererExtension) {
  extension.customResourceColumns = [
    columnsFor(ExampleV1alpha1, {
      columns: {
        Ready: { Render: ExampleV1alpha1Column },
        Status: { hidden: true },
        Revision: {
          Render: ({ object, value, column }) => `${object.spec.title ?? ""} ${String(value)} ${column.name}`,
        },
      },
    }),
    columnsFor(ExampleV1alpha2, { columns: { Ready: { Render: ExampleV1alpha2ColumnClass } }, apiVersions: ["v2"] }),
    // @ts-expect-error a function component written for `Pod`, registered for `Deployment`
    columnsFor(Deployment, { columns: { Ready: { Render: PodColumn } } }),
    // @ts-expect-error a function component written for `v1alpha1`, registered for `v1alpha2`
    columnsFor(ExampleV1alpha2, { columns: { Ready: { Render: ExampleV1alpha1Column } } }),
    // @ts-expect-error a class component written for `v1alpha2`, registered for `v1alpha1`
    columnsFor(ExampleV1alpha1, { columns: { Ready: { Render: ExampleV1alpha2ColumnClass } } }),
    // @ts-expect-error an entry with both `Render` and `hidden: true`
    columnsFor(ExampleV1alpha1, { columns: { Ready: { Render: ExampleV1alpha1Column, hidden: true } } }),
    // @ts-expect-error an entry with neither `Render` nor `hidden: true`
    columnsFor(ExampleV1alpha1, { columns: { Ready: {} } }),
    // @ts-expect-error `hidden` is only ever `true`
    columnsFor(ExampleV1alpha1, { columns: { Ready: { hidden: false } } }),
  ];
}

// The functions of a kind are typed with the object as `any`, so that one
// written for a model class fits, a built-in class or an extension's own.
declare const example: ExampleV1alpha1;

export function checkResourceMaps(extension: RendererExtension): RendererResourceMapProps[] {
  const ref = { kind: "Example", apiVersion: "example.freelens.app/v1alpha1" };
  const service = { kind: "Service", apiVersion: "v1" };
  const kinds: RendererResourceMapKind[] = [
    {
      ...ref,
      shortName: "EX",
      lane: { before: service },
      onlyConnected: (object: ExampleV1alpha1, { isWholeCluster }) => !isWholeCluster && !object.spec.active,
      relate: (object: ExampleV1alpha1) => [
        { ref: { ...service, name: object.getName(), namespace: object.getNs() }, label: "routes to" },
        { ref: { ...service, name: "gateway" }, direction: "from" },
        { ref: { kind: "ConfigMap", apiVersion: "v1", name: "values", namespace: object.getNs() }, optional: true },
      ],
      statusOf: (object: ExampleV1alpha1) => ({ health: object.spec.active ? "ok" : "unknown", status: "Active" }),
      shortStatusOf: (object: ExampleV1alpha1) => (object.spec.active ? undefined : "II"),
      detailOf: (object: ExampleV1alpha1) => object.spec.title,
      expects: () => ({ after: { what: "Service", kinds: [service], isInAnyNamespace: true } }),
    },
    { kind: "Pod", apiVersion: "v1", onlyConnected: true, detailOf: (pod: Renderer.K8sApi.Pod) => pod.getNodeName() },
  ];

  extension.resourceMaps = [
    { maps: ["workloads", "network", "storage", "access-control"], kinds },
    // @ts-expect-error there is no map of this section
    { maps: ["overview"], kinds },
    // @ts-expect-error a registration names its maps
    { kinds },
    // @ts-expect-error a kind without its `apiVersion`
    { maps: ["network"], kinds: [{ kind: "Example" }] },
    // @ts-expect-error a lane is one of `with`, `before` and `after`
    { maps: ["network"], kinds: [{ ...ref, lane: { above: service } }] },
    // @ts-expect-error a related object has a name
    { maps: ["network"], kinds: [{ ...ref, relate: () => [{ ref: service }] }] },
    // @ts-expect-error there is no such health
    { maps: ["network"], kinds: [{ ...ref, statusOf: () => ({ health: "green" }) }] },
    // @ts-expect-error a detail is a text
    { maps: ["network"], kinds: [{ ...ref, detailOf: () => 1 }] },
    // @ts-expect-error what is expected has kinds
    { maps: ["network"], kinds: [{ ...ref, expects: () => ({ after: { what: "Service" } }) }] },
  ];

  return [
    {},
    { kinds, height: "fill", lanes: [{ title: "In", kinds: [service] }], defaultGroupBy: "label:app" },
    { kinds, objects: [example, { ...service, name: "web" }], current: example, exclude: [example], expand: "related" },
    // @ts-expect-error an object is named by its kind, its version and its name
    { objects: [service] },
    // @ts-expect-error there is no such click
    { onObjectClick: "open" },
    // @ts-expect-error a map has no nodes of its own
    { nodes: [] },
  ];
}
