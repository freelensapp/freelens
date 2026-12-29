/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { act, createEvent, fireEvent } from "@testing-library/react";
import { noop } from "es-toolkit";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createCustomResourceStoreInjectable from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import { keyOfNameList, type NameList } from "../../../features/object-names/common/object-names";
import createObjectNamesInjectable from "../../../features/object-names/renderer/create-object-names.injectable";
import userPreferencesStateInjectable, {
  type UserPreferencesState,
} from "../../../features/user-preferences/common/state.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import { type DiRender, renderFor } from "../test-utils/renderFor";
import { type BeadJob, type CreateBeadWorker, createBeadWorkerInWindow, doBeadJob } from "./bead-worker";
import createBeadWorkerInjectable from "./create-bead-worker.injectable";
import { prepareLayout } from "./layout";
import { ResourceMap } from "./resource-map";
import { expectsOfReplicas } from "./workloads/workloads-expectations";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { ResourceMapProps } from "./resource-map";
import type { ResourceMapKind } from "./source";

// Counts how often the map is laid out.
vi.mock("./layout", async (importOriginal) => {
  const layout = await importOriginal<typeof import("./layout")>();

  return { ...layout, prepareLayout: vi.fn(layout.prepareLayout) };
});

const kinds: ResourceMapKind[] = [
  { kind: "Deployment", apiVersion: "apps/v1" },
  { kind: "Pod", apiVersion: "v1" },
  { kind: "Secret", apiVersion: "v1", onlyConnected: true },
  { kind: "PersistentVolumeClaim", apiVersion: "v1", onlyConnected: true },
];

const object = (
  kind: string,
  apiVersion: string,
  name: string,
  { owner, labels, namespace = "shop", ...fields }: any = {},
) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: {
      name,
      namespace,
      labels,
      uid: `${kind}-${namespace}-${name}`,
      resourceVersion: "1",
      selfLink: `/${kind}/${namespace}/${name}`,
      ownerReferences: owner && [
        { apiVersion: owner.apiVersion, kind: owner.kind, name: owner.getName(), uid: owner.getId() },
      ],
    },
    ...fields,
  } as any);

const app = (name: string, { claim = "", namespace = "shop" } = {}) => {
  const labels = { app: name };
  const deployment = object("Deployment", "apps/v1", name, {
    labels,
    namespace,
    spec: {
      replicas: 2,
      template: {
        spec: {
          containers: [{ image: `${name}:v1.2.3`, envFrom: [{ secretRef: { name: `${name}-secret` } }] }],
          volumes: claim ? [{ persistentVolumeClaim: { claimName: claim } }] : [],
        },
      },
    },
    status: { readyReplicas: 2 },
  });
  const replicaSet = object("ReplicaSet", "apps/v1", `${name}-abc`, { labels, namespace, owner: deployment });
  const pods = ["1", "2"].map((index) =>
    object("Pod", "v1", `${name}-abc-${index}`, {
      labels,
      namespace,
      owner: replicaSet,
      status: { phase: "Running", containerStatuses: [{ ready: true }] },
    }),
  );

  return { Deployment: [deployment], ReplicaSet: [replicaSet], Pod: pods };
};

const createStore = (kind: string, apiVersion: string) =>
  observable(
    {
      api: { kind, apiVersionWithGroup: apiVersion },
      contextItems: [] as KubeObject[],
      items: [] as KubeObject[],
      isLoaded: false,
      failedLoading: false,
      loadErrors: [] as Error[],
    },
    { api: false },
    { deep: false },
  );

describe("<ResourceMap />", () => {
  let stores: Record<string, ReturnType<typeof createStore>>;
  let clusterContext: { hasSelectedAll: boolean; contextNamespaces: string[] };
  let render: DiRender;
  let preferences: UserPreferencesState;
  let createWorker: CreateBeadWorker;
  const showDetails = vi.fn();
  const logError = vi.fn();
  const unsubscribe = vi.fn();
  /** The stores that a map made for itself, by their kinds. */
  const ownStores: typeof stores = {};
  /** The names that arrived, by their lists, and the lists that each open map asks for. */
  const names = observable.map<string, readonly string[] | "failed">([], { deep: false });
  const followedLists: { lists: readonly NameList[] }[] = [];
  const subscribeStores = vi.fn(() => unsubscribe);
  // jsdom has no layout, and does not define it.
  const scrollTo = vi.fn();

  /** Loads the stores with the objects of the applications. */
  const load = (...apps: Partial<Record<string, KubeObject[]>>[]) =>
    act(() => {
      runInAction(() => {
        for (const [kind, store] of Object.entries(stores)) {
          store.contextItems = apps.flatMap((objects) => objects[kind] ?? []);
          store.isLoaded = true;
        }
      });
      vi.advanceTimersByTime(500);
    });
  const settle = () => act(() => void vi.advanceTimersByTime(500));
  const renderMap = (props: Partial<ResourceMapProps> = {}) => render(<ResourceMap kinds={kinds} {...props} />);

  const placeOf = (element: HTMLElement) =>
    (
      /translate\((.+)px, ?(.+)px\)/.exec(element.closest<HTMLElement>(".react-flow__node")?.style.transform ?? "") ??
      []
    )
      .slice(1)
      .map(Number);
  /** Holds a bead and drags it by some pixels. */
  const startDrag = (element: HTMLElement, x: number, y: number) => {
    const send = (type: "mouseDown" | "mouseMove" | "mouseUp", part: number) => {
      const event = createEvent[type](element, { button: 0, clientX: 500 + x * part, clientY: 500 + y * part });

      // jsdom takes no `view` that is a proxy of its window, as the one of Vitest is.
      Object.defineProperty(event, "view", { value: window });
      fireEvent(element, event);
    };

    send("mouseDown", 0);
    for (const part of [0.5, 1]) send("mouseMove", part);

    return {
      moveOn: () => send("mouseMove", 2),
      /** Lets it go, which is a click for the browser. */
      end: () => {
        send("mouseUp", 1);
        fireEvent.click(element, { detail: 1 });
        // The next click is one of its own.
        settle();
      },
    };
  };
  const drag = (element: HTMLElement, x: number, y: number) => startDrag(element, x, y).end();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    names.clear();
    createWorker = createBeadWorkerInWindow;
    followedLists.length = 0;
    Element.prototype.scrollTo = scrollTo;
    Element.prototype.scrollBy = noop;

    stores = {
      Deployment: createStore("Deployment", "apps/v1"),
      ReplicaSet: createStore("ReplicaSet", "apps/v1"),
      Pod: createStore("Pod", "v1"),
      PersistentVolumeClaim: createStore("PersistentVolumeClaim", "v1"),
    };
    clusterContext = observable({ hasSelectedAll: true, contextNamespaces: ["shop"] });

    const apiManager = {
      getApiByKind: (kind: string) => stores[kind]?.api,
      getApi: () => undefined,
      getStore: ({ kind }: { kind: string }) => stores[kind],
      lookupApiLink: ({ kind, namespace, name }: any) => `/${kind}/${namespace}/${name}`,
    };
    const di = getDiForUnitTesting();

    di.override(apiManagerInjectable, () => apiManager as unknown as ApiManager);
    di.override(clusterFrameContextForNamespacedResourcesInjectable, () => clusterContext as any);
    di.override(subscribeStoresInjectable, () => subscribeStores);
    di.override(showDetailsInjectable, () => showDetails);
    di.override(createObjectNamesInjectable, () => () => {
      const followed: (typeof followedLists)[number] = { lists: [] };

      followedLists.push(followed);

      return {
        follow: (lists) => void (followed.lists = lists),
        namesOf: (list) => {
          const known = names.get(keyOfNameList(list));

          return known === "failed" ? undefined : known && new Set(known);
        },
        isFailed: (list) => names.get(keyOfNameList(list)) === "failed",
      };
    });
    di.override(loggerInjectionToken, () => ({ error: logError, warn: noop, info: noop, debug: noop, silly: noop }));
    di.override(
      createCustomResourceStoreInjectable,
      () =>
        ((api: { kind: string; apiVersionWithGroup: string }) => {
          ownStores[api.kind] = createStore(api.kind, api.apiVersionWithGroup);

          return ownStores[api.kind];
        }) as any,
    );
    di.override(createBeadWorkerInjectable, () => (onPlaced) => createWorker(onPlaced));
    preferences = di.inject(userPreferencesStateInjectable);
    render = renderFor(di);
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(Element.prototype, "scrollTo");
    Reflect.deleteProperty(Element.prototype, "scrollBy");
  });

  it("shows a spinner until every kind is loaded, and never loads the Secrets", () => {
    const rendered = renderMap();

    expect(rendered.getByTestId("resource-map-spinner")).toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-summary")).toBeEmptyDOMElement();
    expect(subscribeStores).toHaveBeenCalledExactlyOnceWith(
      [stores.Deployment, stores.Pod, stores.PersistentVolumeClaim, stores.ReplicaSet],
      expect.anything(),
    );

    act(() => {
      runInAction(() => {
        stores.Pod.isLoaded = true;
      });
      vi.advanceTimersByTime(500);
    });
    expect(rendered.getByTestId("resource-map-spinner")).toBeInTheDocument();

    load(app("web"));
    expect(rendered.queryByTestId("resource-map-spinner")).not.toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^4 objects$/);
  });

  it("says that there is nothing to show, without a toolbar", () => {
    const rendered = renderMap();

    load();

    expect(rendered.getByText("No resources to show")).toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^0 objects$/);
    expect(rendered.queryByTestId("resource-map-toolbar")).not.toBeInTheDocument();
  });

  it("stops following the cluster when it is closed", () => {
    renderMap().unmount();

    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("does not load again for new lists of the same kinds", () => {
    const rendered = renderMap();

    rendered.rerender(<ResourceMap kinds={kinds.map((kind) => ({ ...kind }))} />);

    expect(subscribeStores).toHaveBeenCalledOnce();
  });

  it("shows a workload with its version, the Secret that it uses and its pods as one card", () => {
    const rendered = renderMap();

    load(app("web"));

    expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web")).toHaveAccessibleName(
      "Deployment, web, 2/2 ready, v1.2.3",
    );
    expect(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret")).toHaveClass("reference");
    expect(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web")).toHaveAccessibleName(
      "Pod, 2 pods, 2/2 ready",
    );
    expect(rendered.queryByTestId("resource-map-node-apps/ReplicaSet/shop/web-abc")).not.toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-frame-shop")).toBeInTheDocument();
  });

  it("says which kind could not be listed, shows the others, and takes nothing of that kind for missing", () => {
    const rendered = renderMap();

    runInAction(() => {
      stores.PersistentVolumeClaim.loadErrors = [new Error("forbidden")];
    });
    load(app("web", { claim: "data" }));

    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(
      "4 objectsCould not list: PersistentVolumeClaim",
    );
    expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web")).toBeInTheDocument();
    expect(rendered.queryByTestId("resource-map-node-/PersistentVolumeClaim/shop/data")).not.toBeInTheDocument();
  });

  it("shows a kind that failed to load as one that could not be listed, and does not wait for it", () => {
    const rendered = renderMap();

    load(app("web"));
    act(() => {
      runInAction(() => {
        stores.Deployment.isLoaded = false;
        stores.Deployment.failedLoading = true;
        stores.Deployment.contextItems = [];
        stores.Deployment.loadErrors = [new Error("timeout")];
      });
      vi.advanceTimersByTime(500);
    });

    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent("Could not list: Deployment");
    expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-1")).toBeInTheDocument();
  });

  it("shows a claim that does not exist, on which a click opens nothing", () => {
    const rendered = renderMap({ onObjectClick: "details" });

    load(app("web", { claim: "data" }));

    const claim = rendered.getByTestId("resource-map-node-/PersistentVolumeClaim/shop/data");

    expect(claim).toHaveAccessibleName("PersistentVolumeClaim, data, Not found");
    expect(claim).toHaveClass("missing", "error");
    expect(claim).toBeDisabled();
    fireEvent.click(claim);
    expect(showDetails).not.toHaveBeenCalled();
  });

  describe("with the names of the Secrets", () => {
    const secret = "resource-map-node-/Secret/shop/web-secret";
    const shop = { kind: "Secret", namespace: "shop" };
    const arrive = (known: readonly string[] | "failed", namespace = "shop") => {
      runInAction(() => names.set(`Secret/${namespace}`, known));
      settle();
    };

    it("shows a Secret as not found from when it is known that it does not exist, and until it does", () => {
      const rendered = renderMap();

      load(app("web"));
      expect(rendered.getByTestId(secret)).toHaveAccessibleName("Secret, web-secret");

      arrive([]);
      expect(rendered.getByTestId(secret)).toHaveAccessibleName("Secret, web-secret, Not found");
      expect(rendered.getByTestId(secret)).toHaveClass("missing", "error");
      expect(rendered.getByTestId("resource-map-summary-to-check")).toHaveTextContent("1 to check");

      arrive(["web-secret"]);
      expect(rendered.getByTestId(secret)).toHaveAccessibleName("Secret, web-secret");
      expect(rendered.getByTestId(secret)).toHaveClass("reference");
      expect(rendered.queryByTestId("resource-map-summary-to-check")).not.toBeInTheDocument();

      arrive([]);
      expect(rendered.getByTestId(secret)).toHaveClass("missing");
    });

    it("names the kind that could not be listed, and says nothing about its objects", () => {
      const rendered = renderMap();

      load(app("web"), app("api", { namespace: "other" }));
      arrive("failed");
      arrive("failed", "other");

      expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^8 objectsCould not list: Secret$/);
      expect(rendered.getByTestId(secret)).toHaveAccessibleName("Secret, web-secret");
    });

    it("follows the lists of the namespaces on the map, and none when it is closed", () => {
      const rendered = renderMap();

      expect(followedLists).toEqual([{ lists: [] }]);

      load(app("web"), app("api"), app("web", { namespace: "other" }));
      expect(followedLists).toEqual([{ lists: [shop, { ...shop, namespace: "other" }] }]);

      load(app("web"));
      expect(followedLists).toEqual([{ lists: [shop] }]);

      rendered.unmount();
      expect(followedLists).toEqual([{ lists: [] }]);
    });

    it("follows none when the map has no Secrets", () => {
      renderMap({ kinds: kinds.filter(({ kind }) => kind !== "Secret") });
      load(app("web"));

      expect(followedLists).toEqual([{ lists: [] }]);
    });

    it("follows only that of a map of given objects, also when its namespace is not selected", () => {
      const { Deployment, ReplicaSet, Pod } = app("web", { namespace: "hidden" });
      const rendered = renderMap({ objects: Deployment, expand: "related" });

      act(() => {
        runInAction(() => {
          for (const [kind, store] of Object.entries(ownStores)) {
            store.items = { Deployment, ReplicaSet, Pod }[kind] ?? [];
            store.isLoaded = true;
          }
        });
        vi.advanceTimersByTime(500);
      });
      expect(followedLists).toEqual([{ lists: [{ ...shop, namespace: "hidden" }] }]);

      arrive([], "hidden");
      expect(rendered.getByTestId("resource-map-node-/Secret/hidden/web-secret")).toHaveClass("missing");

      rendered.unmount();
      expect(followedLists).toEqual([{ lists: [] }]);
    });
  });

  it("opens the pods of a workload on a click, and collapses them again", () => {
    const rendered = renderMap();

    load(app("web"));
    fireEvent.click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web"));

    expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-1")).toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-2")).toBeInTheDocument();
    expect(rendered.queryByTestId("resource-map-node-pods:apps/Deployment/shop/web")).not.toBeInTheDocument();
    expect(showDetails).not.toHaveBeenCalled();

    fireEvent.click(rendered.getByTestId("resource-map-toolbar-collapse-all"));

    expect(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web")).toBeInTheDocument();
    expect(rendered.queryByTestId("resource-map-toolbar-collapse-all")).not.toBeInTheDocument();
  });

  it("opens the details at once when a click should, and keeps the drawer open that closes on a click outside it", () => {
    const rendered = renderMap({ onObjectClick: "details" });

    load(app("web"));

    const isNotPrevented = fireEvent.click(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web"));

    expect(showDetails).toHaveBeenCalledExactlyOnceWith("/Deployment/shop/web", false);
    expect(isNotPrevented).toBe(false);

    fireEvent.click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"));
    expect(showDetails).toHaveBeenLastCalledWith("/Secret/shop/web-secret", false);
  });

  describe("narrowed down to an object", () => {
    const web = "resource-map-node-apps/Deployment/shop/web";
    const api = "resource-map-node-apps/Deployment/shop/api";
    const wholeMap = "resource-map-toolbar-whole-map";
    const click = (element: HTMLElement, detail = 1) => fireEvent.click(element, { detail });

    it("shows only what is connected with it on the first click, and its details on the second one", () => {
      const rendered = renderMap();

      load(app("web", { claim: "data" }), app("api"));
      expect(rendered.getByTestId(web)).toHaveAttribute(
        "title",
        expect.stringContaining("Click to show only what is connected"),
      );
      expect(click(rendered.getByTestId(web))).toBe(false);

      expect(rendered.getByTestId(web)).toHaveAttribute("aria-current", "true");
      expect(rendered.getByTestId(web)).toHaveClass("current");
      expect(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret")).toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web")).toBeInTheDocument();
      expect(rendered.queryByTestId(api)).not.toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^5 objects1 to check$/);
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment web");
      expect(showDetails).not.toHaveBeenCalled();

      click(rendered.getByTestId(web));
      expect(showDetails).toHaveBeenCalledExactlyOnceWith("/Deployment/shop/web", false);

      // Another object takes its place.
      click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"));
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Secret web-secret");
      expect(showDetails).toHaveBeenCalledOnce();

      click(rendered.getByTestId(wholeMap));
      expect(rendered.getByTestId(api)).toBeInTheDocument();
      expect(rendered.queryByTestId(wholeMap)).not.toBeInTheDocument();
      expect(rendered.getByTestId(web)).not.toHaveAttribute("aria-current");
    });

    it("opens the details on a double click, wherever the second click lands on the narrowed map", () => {
      const rendered = renderMap();

      load(app("web"), app("api"));
      click(rendered.getByTestId(web));
      expect(click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"), 2)).toBe(false);

      expect(showDetails).toHaveBeenCalledExactlyOnceWith("/Deployment/shop/web", false);
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment web");

      // A third one opens nothing more, and the next click is on its own.
      click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"), 3);
      expect(showDetails).toHaveBeenCalledOnce();
      click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"));
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Secret web-secret");
    });

    it("does not take the second click on the pods of a workload for one on the pod that comes in their place", () => {
      const rendered = renderMap();

      load(app("web"), app("api"));
      click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web"));
      click(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-1"), 2);

      expect(rendered.queryByTestId(wholeMap)).not.toBeInTheDocument();
      expect(showDetails).not.toHaveBeenCalled();
    });

    it("never opens the details when a click should only narrow the map", () => {
      const rendered = renderMap({ onObjectClick: "narrow" });

      load(app("web"), app("api"));
      click(rendered.getByTestId(web));
      click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"), 2);

      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment web");
      expect(rendered.getByTestId(web)).toBeDisabled();
      expect(showDetails).not.toHaveBeenCalled();
    });

    it("does not narrow the map when a click on an object should do nothing, and still opens the pods", () => {
      const rendered = renderMap({ onObjectClick: "none" });

      load(app("web"), app("api"));
      expect(rendered.getByTestId(web)).toBeDisabled();
      expect(rendered.getByTestId(web).title).not.toContain("Click");

      click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web"));
      expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-1")).toBeDisabled();
    });

    /** The width that a map takes in the canvas, which is that of its content and its margins. */
    const contentWidth = (canvas: HTMLElement) =>
      Number.parseFloat((canvas.querySelector(".content") as HTMLElement).style.width);

    it("goes back to where the whole map was scrolled and zoomed to", () => {
      const rendered = renderMap();
      const canvasOf = () => rendered.container.querySelector(".canvas") as HTMLElement;

      load(app("web"), app("api"));
      settle();

      const initialWidth = contentWidth(canvasOf());

      fireEvent.click(rendered.getByText("remove"));

      const zoomedWidth = contentWidth(canvasOf());

      expect(zoomedWidth).toBeLessThan(initialWidth);
      Object.assign(canvasOf(), { scrollLeft: 30, scrollTop: 70 });

      fireEvent.click(rendered.getByTestId(web), { detail: 1, clientX: 100, clientY: 50 });
      // The zoom that showed all of the map would make the few cards small.
      expect(contentWidth(canvasOf())).toBe(initialWidth);
      settle();
      scrollTo.mockClear();

      // The place is that of the whole map, and not of a narrowed one.
      Object.assign(canvasOf(), { scrollLeft: 1, scrollTop: 2 });
      click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"));
      settle();
      scrollTo.mockClear();

      click(rendered.getByTestId(wholeMap));
      settle();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith(30, 70);
      expect(contentWidth(canvasOf())).toBe(zoomedWidth);
    });

    it("goes back by itself when the object is deleted, and to the beginning when other namespaces are selected", () => {
      const rendered = renderMap();
      const canvas = () => rendered.container.querySelector(".canvas") as HTMLElement;

      load(app("web"), app("api"));
      settle();
      Object.assign(canvas(), { scrollLeft: 30, scrollTop: 70 });
      click(rendered.getByTestId(web));
      settle();
      scrollTo.mockClear();

      load(app("api"));
      expect(rendered.getByTestId(api)).toBeInTheDocument();
      expect(rendered.queryByTestId(wholeMap)).not.toBeInTheDocument();
      settle();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith(30, 70);

      click(rendered.getByTestId(api));
      settle();
      scrollTo.mockClear();
      act(() => {
        runInAction(() => {
          clusterContext.hasSelectedAll = false;
        });
      });
      settle();
      expect(rendered.getByTestId(wholeMap)).toBeInTheDocument();
      click(rendered.getByTestId(wholeMap));
      settle();
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    });

    it("stays narrowed down while the cluster changes, without moving", () => {
      const rendered = renderMap();

      load(app("web"), app("api"));
      click(rendered.getByTestId(web));
      settle();
      scrollTo.mockClear();

      load(app("web", { claim: "data" }), app("api"), app("new"));
      settle();
      expect(rendered.getByTestId("resource-map-node-/PersistentVolumeClaim/shop/data")).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-node-apps/Deployment/shop/new")).not.toBeInTheDocument();
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  describe("finding an object", () => {
    const wholeMap = "resource-map-toolbar-whole-map";
    const summary = "resource-map-summary";
    const web = "resource-map-node-apps/Deployment/shop/web";
    const input = () => document.getElementById("resource-map-toolbar-find") as HTMLInputElement;
    const type = (value: string) => fireEvent.change(input(), { target: { value } });
    const press = (key: string) => fireEvent.keyDown(input(), { key, code: key });
    const matches = () => [...document.querySelectorAll(".ResourceMapMatches .match")];
    /** What the list says about each match, such as `Deployment web shop`. */
    const listed = () => matches().map((match) => [...match.children].map(({ textContent }) => textContent).join(" "));
    const focusedMatch = () => document.querySelector(".Select__option--is-focused")?.textContent;

    it("narrows the map down to an object in a collapsed namespace, from the keyboard alone, and back", () => {
      const rendered = renderMap({ maxNodes: 6 });

      load(app("web"), app("web", { namespace: "other" }), app("api", { namespace: "other" }));
      settle();
      expect(rendered.getByTestId("resource-map-node-namespace:shop")).toBeInTheDocument();
      scrollTo.mockClear();

      type("deploy web");
      // The namespace tells them apart.
      expect(listed()).toEqual(["Deployment web other", "Deployment web shop"]);
      press("ArrowDown");
      press("Enter");

      expect(rendered.getByTestId(web)).toHaveAttribute("aria-current", "true");
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment web");
      expect(rendered.queryByTestId(/namespace:/)).not.toBeInTheDocument();
      expect(showDetails).not.toHaveBeenCalled();
      expect(input()).toHaveValue("");
      expect(matches()).toEqual([]);
      settle();
      expect(scrollTo).toHaveBeenCalledOnce();
      expect(scrollTo).not.toHaveBeenCalledWith(0, 0);

      fireEvent.click(rendered.getByTestId(wholeMap));
      expect(rendered.getByTestId("resource-map-node-namespace:shop")).toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-node-namespace:other")).toBeInTheDocument();
    });

    it("finds an object that is left out", () => {
      const rendered = renderMap({ maxNodes: 1 });

      load(app("web"), app("api", { namespace: "other" }));
      expect(rendered.getByTestId(summary)).toHaveTextContent(/4 not shown/);
      type("deploy web");
      press("Enter");

      expect(rendered.getByTestId(web)).toBeInTheDocument();
    });

    it("finds a pod that is folded into its workload, and what is not found", () => {
      const rendered = renderMap();

      load(app("web", { claim: "gone" }), app("api"));
      type("web-abc-2");
      expect(listed()).toEqual(["Pod web-abc-2 shop"]);
      press("Enter");
      expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-2")).toHaveAttribute("aria-current", "true");
      expect(rendered.getByTestId(web)).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-node-apps/Deployment/shop/api")).not.toBeInTheDocument();

      // It finds all that there is, and not only what the map is narrowed down to.
      type("api");
      expect(listed()).toContain("Deployment api shop");
      type("gone");
      expect(listed()).toEqual(["PersistentVolumeClaim gone shop Not found"]);
      press("Enter");
      expect(rendered.getByTestId("resource-map-node-/PersistentVolumeClaim/shop/gone")).toHaveClass(
        "missing",
        "current",
      );
    });

    it("shows an object whose group is larger than the map has room for", () => {
      const rendered = renderMap({ maxNodes: 8 });
      const names = Array.from({ length: 12 }, (_, index) => `web-${index}`);
      const spec = { template: { spec: { containers: [{ envFrom: [{ secretRef: { name: "shared" } }] }] } } };

      load({ Deployment: names.map((name) => object("Deployment", "apps/v1", name, { spec })) });
      expect(rendered.getByTestId("resource-map-node-namespace:shop")).toBeInTheDocument();
      type("shared");
      press("Enter");

      expect(rendered.getByTestId("resource-map-node-/Secret/shop/shared")).toHaveAttribute("aria-current", "true");
      expect(rendered.getAllByTestId(/^resource-map-node-/)).toHaveLength(8);
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^13 objects, 5 not shown/);
    });

    it("shows an object of a hidden kind alone, and does not change what is hidden", () => {
      const rendered = renderMap();
      const pod = "resource-map-node-/Pod/shop/web-abc-1";

      load(app("web"), app("api"));
      fireEvent.click(rendered.getByLabelText("Pod (4)"));
      type("pod web-abc-1");
      expect(listed()).toEqual(["Pod web-abc-1 shop Hidden kind"]);
      press("Enter");

      expect(rendered.getByTestId(pod)).toHaveAttribute("aria-current", "true");
      expect(rendered.getByTestId("resource-map-toolbar-kinds")).toHaveTextContent("Kinds: 1 hidden");
      // The only pod on the narrowed map is the one that is shown.
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^3 objects$/);

      fireEvent.click(rendered.getByTestId(wholeMap));
      expect(rendered.queryByTestId(pod)).not.toBeInTheDocument();
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^4 objects, 4 hidden$/);

      // Also when nothing else is on the map.
      for (const label of ["Deployment (2)", "Secret (2)"]) fireEvent.click(rendered.getByLabelText(label));
      expect(rendered.getByText("All kinds are hidden")).toBeInTheDocument();
      type("pod web-abc-1");
      press("Enter");
      expect(rendered.getByTestId(pod)).toBeInTheDocument();
    });

    it("follows the cluster with an open list, and keeps the choice on the same object", () => {
      const rendered = renderMap();

      load(app("api"), app("web"), app("zoo"));
      type("deploy");
      press("ArrowDown");
      expect(focusedMatch()).toContain("web");

      load(app("api"), app("new"), app("web"), app("zoo"));
      expect(listed()).toHaveLength(4);
      expect(focusedMatch()).toContain("web");

      load(app("api"), app("new"), app("zoo"));
      expect(listed()).toEqual(["Deployment api shop", "Deployment new shop", "Deployment zoo shop"]);
      press("Enter");
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment api");
    });

    it("goes back to the whole map when the object is deleted", () => {
      const rendered = renderMap();

      load(app("api"), app("web"));
      type("deploy web");
      press("Enter");
      expect(rendered.getByTestId(wholeMap)).toBeInTheDocument();
      load(app("api"));
      expect(rendered.queryByTestId(wholeMap)).not.toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api")).toBeInTheDocument();
    });

    it("says when nothing matches, and how many matches there are when it lists only the first", () => {
      renderMap();

      load(...Array.from({ length: 30 }, (_, index) => app(`web-${index}`)));
      type("nothing");
      expect(listed()).toEqual([]);
      expect(document.querySelector(".ResourceMapMatches")).toHaveTextContent("No object found");
      press("Enter");
      expect(document.querySelector("[data-testid='resource-map-toolbar-whole-map']")).not.toBeInTheDocument();

      type("web");
      expect(listed()).toHaveLength(50);
      expect(document.querySelector(".ResourceMapMatches")).toHaveTextContent(/^First 50 of 120, type more/);
      type("web-7 deploy");
      expect(listed()).toEqual(["Deployment web-7 shop"]);
      expect(document.querySelector(".ResourceMapMatches")).not.toHaveTextContent("First");
    });

    it("puts the choice on the best match of each text", () => {
      renderMap();

      load({ Deployment: ["podinfo", "zoo"].map((name) => object("Deployment", "apps/v1", name)) }, app("zeta"));
      type("po");
      expect(focusedMatch()).toContain("podinfo");
      type("pod");
      expect(focusedMatch()).toContain("zeta-abc-1");
    });

    it("does not lay the map out while the user types", () => {
      renderMap();

      load(app("api"), app("web"));
      vi.mocked(prepareLayout).mockClear();
      for (const text of ["d", "de", "deploy", "deploy web"]) type(text);
      press("ArrowDown");
      expect(prepareLayout).not.toHaveBeenCalled();

      press("Enter");
      expect(prepareLayout).toHaveBeenCalled();
    });

    it("keeps Escape to itself, and chooses nothing when the user leaves it", () => {
      const rendered = renderMap();
      const onKeyDown = vi.fn();

      load(app("api"), app("web"));
      // An open details drawer listens there.
      window.addEventListener("keydown", onKeyDown);
      type("web");
      press("Escape");
      expect(matches()).toEqual([]);
      press("Escape");
      expect(onKeyDown).not.toHaveBeenCalled();
      window.removeEventListener("keydown", onKeyDown);

      type("web");
      press("Tab");
      fireEvent.blur(input());
      expect(matches()).toEqual([]);
      expect(rendered.queryByTestId(wholeMap)).not.toBeInTheDocument();
    });

    it("opens the details with a double click on a match, wherever the second click lands on the map", () => {
      const rendered = renderMap();

      load(app("api"), app("web"));
      type("deploy web");
      fireEvent.click(document.querySelector(".Select__option") as Element, { detail: 1 });
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment web");
      expect(showDetails).not.toHaveBeenCalled();

      fireEvent.click(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret"), { detail: 2 });
      expect(showDetails).toHaveBeenCalledExactlyOnceWith("/Deployment/shop/web", false);
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("Deployment web");
    });

    it("is only on a map that a click narrows down", () => {
      const rendered = renderMap({ onObjectClick: "narrow" });

      load(app("web"));
      expect(input()).toBeInTheDocument();

      for (const onObjectClick of ["details", "none"] as const) {
        rendered.rerender(<ResourceMap kinds={kinds} onObjectClick={onObjectClick} />);
        expect(rendered.getByTestId("resource-map-toolbar")).toBeInTheDocument();
        expect(input()).not.toBeInTheDocument();
      }
    });
  });

  it("narrows the map down to the problems that it has no room for, and keeps them when they are over", () => {
    const rendered = renderMap({ maxNodes: 1 });
    const missing = "resource-map-node-/PersistentVolumeClaim/shop/gone";
    const claim = object("PersistentVolumeClaim", "v1", "gone", { status: { phase: "Bound" } });

    load(app("web", { claim: "gone" }), app("api", { namespace: "other" }));
    fireEvent.click(rendered.getByTestId("resource-map-summary-problems"));
    rendered.rerender(<ResourceMap kinds={kinds} maxNodes={5} />);

    expect(rendered.getByTestId(missing)).toHaveClass("missing");
    expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web")).toBeInTheDocument();
    expect(rendered.queryByTestId("resource-map-node-apps/Deployment/other/api")).not.toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-toolbar-whole-map")).toHaveTextContent("Problems");

    load({ ...app("web", { claim: "gone" }), PersistentVolumeClaim: [claim] }, app("api", { namespace: "other" }));
    expect(rendered.getByTestId(missing)).toHaveClass("ok");

    fireEvent.click(rendered.getByTestId("resource-map-toolbar-whole-map"));
    expect(rendered.getByTestId("resource-map-node-namespace:other")).toBeInTheDocument();
  });

  describe("with kinds that say something about their objects", () => {
    const release = { kind: "Release", apiVersion: "example.com/v1" };
    const web = "resource-map-node-apps/Deployment/shop/web";
    const node = "resource-map-node-example.com/Release/shop/web";
    const withRelease = (entry: Partial<ResourceMapKind> = {}) => [...kinds, { ...release, ...entry }];
    const releases = { Release: [object(release.kind, release.apiVersion, "web")] };
    const relate = () => [
      { ref: { kind: "Deployment", apiVersion: "apps/v1", name: "web", namespace: "shop" }, label: "manages" },
      { ref: { kind: "Deployment", apiVersion: "apps/v1", name: "gone", namespace: "shop" } },
      { ref: { kind: "Ingress", apiVersion: "networking.k8s.io/v1", name: "not-on-the-map", namespace: "shop" } },
    ];

    beforeEach(() => {
      stores.Release = createStore(release.kind, release.apiVersion);
    });

    it("draws what they are connected with, as far as it is on the map, and their status and version", () => {
      const rendered = renderMap({
        kinds: withRelease({
          relate,
          statusOf: () => ({ health: "warning", status: "Upgrading" }),
          detailOf: () => "v7",
          expects: () => ({ before: { what: "Source", kinds: [{ kind: "Source", apiVersion: "example.com/v1" }] } }),
        }),
      });

      load(app("web"), releases);

      expect(rendered.getByTestId(node)).toHaveAccessibleName("Release, web, Upgrading, v7");
      expect(rendered.getByTestId(node)).toHaveClass("warning");
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/gone")).toHaveClass("missing");
      expect(rendered.queryByTestId(/not-on-the-map/)).not.toBeInTheDocument();
    });

    it("has their columns and their short names", () => {
      const rendered = renderMap({
        kinds: withRelease({ shortName: "REL", lane: { with: { kind: "Pod", apiVersion: "v1" } } }),
      });

      load(app("web"), releases);
      expect(rendered.getByText("Pod, Release")).toBeInTheDocument();

      fireEvent.click(rendered.getByTestId("resource-map-toolbar-style"));
      expect(rendered.getByTestId(node)).toHaveTextContent(/^RELweb$/);
    });

    it("stays when functions fail, and logs each of them once with its name and the kind", () => {
      const fail = () => {
        throw new Error("no spec");
      };
      const failing = {
        relate: fail,
        statusOf: fail,
        shortStatusOf: fail,
        detailOf: fail,
        expects: fail,
        onlyConnected: fail,
      };
      const rendered = renderMap({ kinds: withRelease(failing) });

      load(app("web"), releases);
      load(app("web"), releases, { Release: [object(release.kind, release.apiVersion, "api")] });
      rendered.rerender(<ResourceMap kinds={withRelease({ ...failing, relate: () => fail() })} />);
      settle();

      // Nothing connects the release, and the map does not know that it should be shown alone.
      expect(rendered.getByTestId(web)).toBeInTheDocument();
      expect(rendered.queryByTestId(node)).not.toBeInTheDocument();
      expect(logError.mock.calls.map(([message]) => message).sort()).toEqual(
        ["detailOf", "expects", "onlyConnected", "relate", "shortStatusOf", "statusOf"].map(
          (name) => `[RESOURCE-MAP]: "${name}" of Release failed for shop/web`,
        ),
      );
    });

    it("uses the latest functions, without loading the lists again", () => {
      const withVersion = (version: string) => withRelease({ detailOf: () => version, relate: () => relate() });
      const rendered = renderMap({ kinds: withVersion("v1") });

      load(app("web"), releases);
      rendered.rerender(<ResourceMap kinds={withVersion("v2")} />);
      settle();

      expect(rendered.getByTestId(node)).toHaveAccessibleName("Release, web, v2");
      expect(subscribeStores).toHaveBeenCalledOnce();
    });

    it("does not build the map again for the same functions in new lists", () => {
      const detailOf = vi.fn(() => "v1");
      const rendered = renderMap({ kinds: withRelease({ detailOf }) });

      load(app("web"), releases);
      detailOf.mockClear();
      rendered.rerender(<ResourceMap kinds={withRelease({ detailOf })} />);
      settle();

      expect(detailOf).not.toHaveBeenCalled();
    });
  });

  describe("with something to check", () => {
    const toCheck = "resource-map-summary-to-check";
    const wholeMap = "resource-map-toolbar-whole-map";
    const denied = "resource-map-node-apps/Deployment/shop/denied";
    const checkedKinds = kinds.map((kind) =>
      kind.kind === "Deployment" ? { ...kind, expects: expectsOfReplicas } : kind,
    );
    /** A workload that gets no pods. */
    const withoutPods = (name: string) => ({ ...app(name), Pod: [] });

    it("says on the card what is missing, in place of what the object is, and why in the tooltip", () => {
      const rendered = renderMap({ kinds: checkedKinds });

      load(withoutPods("denied"), app("web"));

      const card = rendered.getByTestId(denied);

      expect(card).toHaveAccessibleName("Deployment, denied, 2/2 ready, v1.2.3, no pods");
      expect(card).toHaveTextContent(/deniedno pods$/);
      expect(card.title).toContain("It leads to no pods");
      expect(card.querySelector(".stub.after.suspicious")).toBeInTheDocument();
      expect(card.querySelector(".stub.before")).not.toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web").querySelector(".stub")).toBeNull();
    });

    it("counts it with what does not exist, and narrows the map down to both", () => {
      const rendered = renderMap({ kinds: checkedKinds });

      load(withoutPods("denied"), app("web", { claim: "gone" }), app("api"));
      expect(rendered.getByTestId(toCheck)).toHaveTextContent(/^2 to check$/);
      fireEvent.click(rendered.getByTestId(toCheck));

      expect(rendered.getByTestId(denied)).toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-node-/PersistentVolumeClaim/shop/gone")).toHaveClass("missing");
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web")).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-node-apps/Deployment/shop/api")).not.toBeInTheDocument();
      expect(rendered.getByTestId(wholeMap)).toHaveTextContent("To check");
      expect(rendered.queryByTestId(toCheck)).not.toBeInTheDocument();

      // One of them is fine now and stays, and another one is new.
      load(app("denied"), withoutPods("new"), app("web", { claim: "gone" }), app("api"));
      expect(rendered.getByTestId(denied)).not.toHaveAccessibleName(expect.stringContaining("no pods"));
      expect(rendered.getByTestId(toCheck)).toHaveTextContent(/^2 to check$/);

      fireEvent.click(rendered.getByTestId(wholeMap));
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api")).toBeInTheDocument();
    });

    it("does not change with the kinds that the user hides, except for the objects of them", () => {
      const rendered = renderMap({ kinds: checkedKinds });

      load(withoutPods("denied"), app("web"));
      fireEvent.click(rendered.getByLabelText("Pod (2)"));
      expect(rendered.getByTestId(toCheck)).toHaveTextContent(/^1 to check$/);
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web").querySelector(".stub")).toBeNull();

      fireEvent.click(rendered.getByLabelText("Deployment (2)"));
      expect(rendered.queryByTestId(toCheck)).not.toBeInTheDocument();
    });

    it("suspects nothing when the kind on the other side could not be listed", () => {
      const rendered = renderMap({ kinds: checkedKinds });

      runInAction(() => {
        stores.Pod.loadErrors = [new Error("forbidden")];
      });
      load(withoutPods("denied"));

      expect(rendered.getByTestId(denied)).toBeInTheDocument();
      expect(rendered.queryByTestId(toCheck)).not.toBeInTheDocument();
    });
  });

  describe("with hidden kinds", () => {
    const web = "resource-map-node-apps/Deployment/shop/web";
    const kindsButton = "resource-map-toolbar-kinds";
    const summary = "resource-map-summary";

    it("hides the kinds that the user chooses, says so, and shows all of them again", () => {
      const rendered = renderMap();

      load(app("web"), app("api"));
      expect(rendered.getByTestId(kindsButton)).toHaveTextContent(/^Kinds/);
      expect(rendered.getByText("Show all")).toBeDisabled();
      expect(
        [...rendered.getByTestId(`${kindsButton}-list`).querySelectorAll(".label")].map((label) => label.textContent),
      ).toEqual(["Deployment (2)", "Pod (4)", "Secret (2)"]);

      fireEvent.click(rendered.getByLabelText("Deployment (2)"));
      fireEvent.click(rendered.getByLabelText("Secret (2)"));

      expect(rendered.queryByTestId(web)).not.toBeInTheDocument();
      // They stand alone without their workload.
      expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-1")).toBeInTheDocument();
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^4 objects, 4 hidden$/);
      expect(rendered.getByTestId(kindsButton)).toHaveTextContent("Kinds: 2 hidden");

      fireEvent.click(rendered.getByLabelText("Deployment (2)"));
      expect(rendered.getByTestId(web)).toBeInTheDocument();

      fireEvent.click(rendered.getByText("Show all"));
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^8 objects$/);
    });

    it("keeps the list when every kind is hidden", () => {
      const rendered = renderMap();

      load({ Pod: [object("Pod", "v1", "alone")] });
      fireEvent.click(rendered.getByLabelText("Pod (1)"));

      expect(rendered.getByText("All kinds are hidden")).toBeInTheDocument();
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^0 objects, 1 hidden$/);

      fireEvent.click(rendered.getByLabelText("Pod (1)"));
      expect(rendered.getByTestId("resource-map-node-/Pod/shop/alone")).toBeInTheDocument();
    });

    it("keeps the kinds of a narrowed map with its numbers, and that of the object which it is about", () => {
      const rendered = renderMap();

      load(app("web", { claim: "data" }), app("api"));
      fireEvent.click(rendered.getByLabelText("Secret (2)"));
      fireEvent.click(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api"), { detail: 1 });

      expect(rendered.getByTestId(summary)).toHaveTextContent(/^3 objects, 1 hidden1 to check$/);
      expect(rendered.getByLabelText("PersistentVolumeClaim (0)")).toBeEnabled();
      expect(rendered.getByLabelText("Deployment (1)")).toBeDisabled();

      fireEvent.click(rendered.getByTestId("resource-map-toolbar-whole-map"));
      expect(rendered.getByLabelText("Deployment (2)")).toBeEnabled();
    });

    it("forgets them when it closes, and stores nothing", () => {
      const rendered = renderMap();

      load(app("web"));
      fireEvent.click(rendered.getByLabelText("Deployment (1)"));
      expect(rendered.getByTestId(kindsButton)).toHaveTextContent("Kinds: 1 hidden");
      expect(preferences.hiddenResourceMapKinds.size).toBe(0);
      rendered.unmount();

      const again = renderMap();

      settle();
      expect(again.getByTestId(web)).toBeInTheDocument();
    });

    it("does not move the map", () => {
      const rendered = renderMap();

      load(app("web"), app("api"));
      settle();
      scrollTo.mockClear();
      fireEvent.click(rendered.getByLabelText("Secret (2)"));
      settle();
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  describe("as beads", () => {
    const web = "resource-map-node-apps/Deployment/shop/web";
    const style = "resource-map-toolbar-style";
    const click = (element: HTMLElement) => fireEvent.click(element, { detail: 1 });

    it("shows every pod as a bead with the letters of its kind, and the cards again", () => {
      const rendered = renderMap();

      load(app("web"));
      click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web"));
      expect(rendered.getByTestId("resource-map-toolbar-collapse-all")).toBeInTheDocument();
      settle();
      scrollTo.mockClear();
      click(rendered.getByTestId(style));

      expect(rendered.getByTestId(web)).toHaveClass("ResourceMapBead", "ok");
      expect(rendered.getByTestId(web)).toHaveTextContent(/^DEPweb$/);
      expect(rendered.getByTestId(web)).toHaveAccessibleName("Deployment, web, 2/2 ready, v1.2.3");
      expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-1")).toHaveTextContent(/^PODweb-abc-1$/);
      expect(rendered.getByTestId("resource-map-node-/Secret/shop/web-secret")).toHaveClass("reference");
      // There is nothing to collapse, and the map is another one.
      expect(rendered.queryByTestId("resource-map-toolbar-collapse-all")).not.toBeInTheDocument();
      settle();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);

      click(rendered.getByTestId(style));
      expect(rendered.getByTestId(web)).toHaveClass("ResourceMapCard");
    });

    it("tells by a short status how many pods are ready when some are not, and by a mark what is missing", () => {
      const rendered = renderMap({
        defaultStyle: "beads",
        kinds: kinds.map((kind) => (kind.kind === "Deployment" ? { ...kind, expects: expectsOfReplicas } : kind)),
      });
      const [web, api] = [app("web"), app("api")];

      for (const { Deployment } of [web, api]) Deployment[0].status = { readyReplicas: 1 };
      load(web, { ...api, Pod: [] });

      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web")).toHaveTextContent(/^DEP1\/2web$/);
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api")).toHaveTextContent(/^DEP!api$/);
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api").title).toContain("It leads to no pods");

      click(rendered.getByTestId("resource-map-summary-to-check"));
      expect(rendered.queryByTestId("resource-map-node-apps/Deployment/shop/web")).not.toBeInTheDocument();
    });

    it("narrows down, hides kinds and collapses namespaces as with the cards", () => {
      const rendered = renderMap({ defaultStyle: "beads", maxNodes: 8 });

      load(app("web"), app("api"));
      click(rendered.getByTestId(web));
      expect(rendered.getByTestId(web)).toHaveAttribute("aria-current", "true");
      expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^4 objects$/);
      click(rendered.getByTestId(web));
      expect(showDetails).toHaveBeenCalledExactlyOnceWith("/Deployment/shop/web", false);

      fireEvent.click(rendered.getByLabelText("Secret (1)"));
      expect(rendered.queryByTestId("resource-map-node-/Secret/shop/web-secret")).not.toBeInTheDocument();
      fireEvent.click(rendered.getByText("Show all"));
      click(rendered.getByTestId("resource-map-toolbar-whole-map"));

      load(app("web"), app("api", { namespace: "other" }), app("more", { namespace: "other" }));
      expect(rendered.getByTestId("resource-map-node-namespace:other")).toHaveClass("ResourceMapBead");
    });

    describe("that the user moves", () => {
      const reset = "resource-map-toolbar-reset-layout";
      it("puts a bead where it is dragged to, without a click, and back with a reset", () => {
        const rendered = renderMap({ defaultStyle: "beads", defaultGroupBy: "none" });

        load(app("web"), app("api"));

        const before = placeOf(rendered.getByTestId(web));
        const other = placeOf(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api"));

        expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
        drag(rendered.getByTestId(web), 40, 60);

        const after = placeOf(rendered.getByTestId(web));

        expect(after).not.toEqual(before);
        expect(placeOf(rendered.getByTestId("resource-map-node-apps/Deployment/shop/api"))).toEqual(other);
        expect(rendered.queryByTestId("resource-map-toolbar-whole-map")).not.toBeInTheDocument();
        expect(showDetails).not.toHaveBeenCalled();

        // It stays there when the cluster changes.
        load(app("web"), app("api"), app("new"));
        expect(placeOf(rendered.getByTestId(web))).toEqual(after);

        load(app("web"), app("api"));
        expect(placeOf(rendered.getByTestId(web))).toEqual(after);

        click(rendered.getByTestId(reset));
        expect(placeOf(rendered.getByTestId(web))).toEqual(before);
        expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
      });

      it("has the moved beads again on the way back from a narrowed map, and not after the cards", () => {
        const rendered = renderMap({ defaultStyle: "beads", defaultGroupBy: "none" });

        load(app("web"), app("api"));

        const before = placeOf(rendered.getByTestId(web));

        drag(rendered.getByTestId(web), 40, 60);

        const after = placeOf(rendered.getByTestId(web));

        expect(after).not.toEqual(before);
        click(rendered.getByTestId(web));
        expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
        click(rendered.getByTestId("resource-map-toolbar-whole-map"));
        expect(placeOf(rendered.getByTestId(web))).toEqual(after);

        click(rendered.getByTestId(style));
        expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
        click(rendered.getByTestId(style));
        expect(placeOf(rendered.getByTestId(web))).toEqual(before);
      });

      it("takes a click that slips by a few pixels for a click", () => {
        const rendered = renderMap({ defaultStyle: "beads" });

        load(app("web"), app("api"));
        drag(rendered.getByTestId(web), 2, 1);

        expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
        expect(rendered.getByTestId("resource-map-toolbar-whole-map")).toHaveTextContent("Deployment web");
      });

      it("leaves the cards in their columns", () => {
        const rendered = renderMap({ onObjectClick: "none" });

        load(app("web"));

        const before = placeOf(rendered.getByTestId(web));

        drag(rendered.getByTestId(web), 40, 60);
        expect(placeOf(rendered.getByTestId(web))).toEqual(before);
        expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
      });
    });

    it("is no button when a click on it does nothing", () => {
      const rendered = renderMap({ defaultStyle: "beads", onObjectClick: "none" });

      load(app("web"));
      expect(rendered.getByRole("img", { name: "Deployment, web, 2/2 ready, v1.2.3" })).toBe(rendered.getByTestId(web));
    });

    it("has frames of the kinds, in place of which the cards have those of the namespaces", () => {
      const rendered = renderMap({ defaultStyle: "beads", defaultGroupBy: "kind" });

      load(app("web"));
      expect(rendered.getByTestId("resource-map-frame-Deployment")).toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-frame-Pod")).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-frame-shop")).not.toBeInTheDocument();

      click(rendered.getByTestId(style));
      expect(rendered.getByTestId("resource-map-frame-shop")).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-frame-Deployment")).not.toBeInTheDocument();
    });
  });

  describe("with a group of beads that takes a while to place", () => {
    const placing = "resource-map-placing";
    const summary = "resource-map-summary";
    const reset = "resource-map-toolbar-reset-layout";
    const wholeMap = "resource-map-toolbar-whole-map";
    const secret = "resource-map-node-/Secret/shop/shared";
    const bead = (name: string) => `resource-map-node-apps/Deployment/shop/${name}`;
    const spec = { template: { spec: { containers: [{ envFrom: [{ secretRef: { name: "shared" } }] }] } } };
    const user = (name: string, fields = {}) => object("Deployment", "apps/v1", name, { spec, ...fields });
    const users = Array.from({ length: 40 }, (_, index) => user(`web-${index}`));
    const loadUsers = (...deployments: KubeObject[]) => load({ Deployment: deployments });
    /** What the worker of the open map has to do. */
    let waiting: BeadJob[];
    const answers = new WeakMap<BeadJob, Parameters<CreateBeadWorker>[0]>();
    const stop = vi.fn(() => {
      waiting = [];
    });
    /** Lets the worker place all that it has. */
    const arrive = () =>
      act(() => {
        // The lines that go around beads come after the beads.
        while (waiting.length > 0) for (const job of waiting.splice(0)) answers.get(job)?.(doBeadJob(job));
      });
    const renderBeads = (props: Partial<ResourceMapProps> = {}) =>
      renderMap({ defaultStyle: "beads", defaultGroupBy: "none", ...props });
    type Rendered = ReturnType<typeof renderMap>;
    const placesOf = (rendered: Rendered) =>
      Object.fromEntries(
        rendered.queryAllByTestId(/^resource-map-node-/).map((each) => [each.dataset.testid, placeOf(each)]),
      );
    /** The places that a map has which shows the objects at once, without anything before. */
    const finalPlacesOf = (...deployments: KubeObject[]) => {
      const rendered = renderBeads();

      loadUsers(...deployments);
      arrive();

      const places = placesOf(rendered);

      rendered.unmount();
      stop.mockClear();

      return places;
    };

    beforeEach(() => {
      waiting = [];
      createWorker = (onDone) => ({
        place: (jobs) => {
          waiting.push(...jobs);
          for (const job of jobs) answers.set(job, onDone);
        },
        stop,
      });
    });

    it("says that they are on their way when the map has none yet, and then shows them", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      expect(rendered.getByTestId(placing)).toHaveTextContent("Placing 41 beads");
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^41 objects$/);
      expect(rendered.queryAllByTestId(/^resource-map-node-/)).toEqual([]);

      arrive();
      expect(rendered.queryByTestId(placing)).not.toBeInTheDocument();
      expect(rendered.getAllByTestId(/^resource-map-node-/)).toHaveLength(41);
    });

    it("leaves the lines to the worker only when beads are in their way", () => {
      const jobs: BeadJob[] = [];
      const create = createWorker;

      createWorker = (onDone) => {
        const worker = create(onDone);

        return {
          ...worker,
          place: (more) => {
            jobs.push(...more);
            worker.place(more);
          },
        };
      };

      const linesOfJobs = () => jobs.splice(0).flatMap((job) => ("lines" in job ? [job.lines.length] : []));
      const clear = renderBeads();

      loadUsers(...users);
      arrive();
      expect(linesOfJobs()).toEqual([]);
      clear.unmount();

      const crowded = renderBeads();

      loadUsers(...Array.from({ length: 80 }, (_, index) => user(`web-${index}`)));
      arrive();

      const [count, ...others] = linesOfJobs();

      expect(others).toEqual([]);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThan(80);
      expect(crowded.queryByTestId(placing)).not.toBeInTheDocument();
    });

    it("places a small group at once, and the cards of a large one", () => {
      const rendered = renderBeads();

      loadUsers(...users.slice(0, 15));
      expect(rendered.getByTestId(secret)).toBeInTheDocument();
      expect(rendered.queryByTestId(placing)).not.toBeInTheDocument();
      rendered.unmount();

      const cards = renderMap();

      loadUsers(...users);
      expect(cards.getByTestId(secret)).toHaveClass("ResourceMapCard");
      expect(waiting).toEqual([]);
    });

    it("leaves the beads where they were, with their latest state, without those that are gone and the new ones", () => {
      const [gone, changed, ...others] = users;
      const ready = user("web-1", { status: { readyReplicas: 1 } });
      const rendered = renderBeads();

      loadUsers(gone, changed, ...others);
      arrive();

      const before = placesOf(rendered);

      loadUsers(ready, ...others, user("new"));

      const { [bead("web-0")]: _, ...rest } = before;

      expect(placesOf(rendered)).toEqual(rest);
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^41 objects, placing 1$/);
      expect(rendered.getByTestId(bead("web-1"))).toHaveClass("ok");
      expect(rendered.getByTestId(bead("web-2"))).not.toHaveClass("ok");

      arrive();
      expect(placesOf(rendered)).toEqual({ ...rest, [bead("new")]: expect.any(Array) });
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^41 objects$/);
    });

    it("takes a bead away at once, without moving the others", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      arrive();

      const { [bead("web-0")]: _, ...rest } = placesOf(rendered);

      loadUsers(...users.slice(1));
      expect(placesOf(rendered)).toEqual(rest);
      arrive();
      expect(placesOf(rendered)).toEqual(rest);
    });

    it("goes on with a layout when only the state of an object changes", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      loadUsers(user("web-0", { status: { readyReplicas: 1 } }), ...users.slice(1));
      expect(stop).not.toHaveBeenCalled();
      expect(waiting).toHaveLength(1);
      arrive();
      expect(rendered.getByTestId(secret)).toBeInTheDocument();
    });

    it("drops a layout after another change, and shows only that of the last one", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      arrive();

      const before = placesOf(rendered);

      stop.mockClear();
      loadUsers(...users, user("new-1"));
      loadUsers(...users, user("new-1"), user("new-2"));
      expect(stop).toHaveBeenCalledOnce();
      expect(waiting).toHaveLength(1);
      expect(placesOf(rendered)).toEqual(before);
      arrive();
      expect(placesOf(rendered)).toEqual({
        ...before,
        [bead("new-1")]: expect.any(Array),
        [bead("new-2")]: expect.any(Array),
      });
      expect(waiting).toEqual([]);
    });

    it("moves on while the cluster changes faster than a layout takes", () => {
      const news = Array.from({ length: 5 }, (_, index) => user(`new-${index}`));
      const rendered = renderBeads();

      loadUsers(...users);
      arrive();
      for (const index of news.keys()) loadUsers(...users, ...news.slice(0, index + 1));
      expect(waiting).toHaveLength(1);
      arrive();
      // The second change was placed, and the last one is on its way.
      expect(rendered.getByTestId(bead("new-1"))).toBeInTheDocument();
      expect(rendered.queryByTestId(bead("new-2"))).not.toBeInTheDocument();
      expect(rendered.getByTestId(summary)).toHaveTextContent(/^46 objects, placing 3$/);
      // It starts from the places that are on the map now, and not from those of before the second one.
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).toHaveProperty("before.parts.0.size", 43);

      const between = placesOf(rendered);

      arrive();
      expect(placesOf(rendered)).toEqual({
        ...between,
        [bead("new-2")]: expect.any(Array),
        [bead("new-3")]: expect.any(Array),
        [bead("new-4")]: expect.any(Array),
      });
    });

    describe("while the user drags a bead", () => {
      // Next to beads that stay, a single one finds its place in a smaller group at once.
      const many = Array.from({ length: 100 }, (_, index) => user(`web-${index}`));
      const expectOnlyNew = (rendered: Rendered, before: ReturnType<typeof placesOf>) => {
        const { [bead("new")]: place, ...others } = placesOf(rendered);

        expect(place).toHaveLength(2);
        expect(others).toEqual(before);
      };

      it("leaves the beads where they are when the layout from before the drag would have moved them", () => {
        const rendered = renderBeads();

        loadUsers(...many);
        arrive();
        loadUsers(...many, user("new"));

        const [old] = waiting;
        const dragging = startDrag(rendered.getByTestId(bead("web-3")), 40, 60);
        const during = placesOf(rendered);

        // The one from before is dropped, for one around the beads.
        expect(waiting).toHaveLength(1);
        expect(waiting[0]).not.toBe(old);
        expect(waiting[0]).toHaveProperty("pinned.size", 101);
        arrive();
        expectOnlyNew(rendered, during);

        dragging.moveOn();
        expect(placesOf(rendered)[bead("web-3")]).not.toEqual(during[bead("web-3")]);
        dragging.end();
        expect(rendered.getByTestId(reset)).toBeInTheDocument();
      });

      it("does the same when the drag is over before the layout arrives", () => {
        const rendered = renderBeads();

        loadUsers(...many);
        arrive();
        loadUsers(...many, user("new"));
        drag(rendered.getByTestId(bead("web-3")), 40, 60);

        const after = placesOf(rendered);

        arrive();
        expectOnlyNew(rendered, after);
      });

      it("keeps the bead under the pointer when a change that came during the drag is placed", () => {
        const rendered = renderBeads();

        loadUsers(...many);
        arrive();

        const dragging = startDrag(rendered.getByTestId(bead("web-3")), 40, 60);

        loadUsers(...many, user("new"));
        dragging.moveOn();

        const during = placesOf(rendered);

        arrive();
        expectOnlyNew(rendered, during);
        dragging.end();
      });
    });

    it("puts the beads back once it is known where to, unless the user drags one in the meantime", () => {
      const final = finalPlacesOf(...users, user("new"));
      const rendered = renderBeads();

      loadUsers(...users);
      arrive();
      drag(rendered.getByTestId(bead("web-3")), 40, 60);
      loadUsers(...users, user("new"));
      arrive();
      // The layout on the map does not know of this one.
      drag(rendered.getByTestId(bead("web-5")), 40, 60);

      const moved = placesOf(rendered);

      fireEvent.click(rendered.getByTestId(reset));
      expect(waiting).toHaveLength(1);
      expect(placesOf(rendered)).toEqual(moved);

      drag(rendered.getByTestId(bead("web-4")), 40, 60);
      arrive();
      expect({ ...placesOf(rendered), [bead("web-4")]: undefined }).toEqual({ ...moved, [bead("web-4")]: undefined });
      expect(placesOf(rendered)[bead("web-4")]).not.toEqual(moved[bead("web-4")]);

      fireEvent.click(rendered.getByTestId(reset));
      arrive();
      expect(placesOf(rendered)).toEqual(final);
      expect(rendered.queryByTestId(reset)).not.toBeInTheDocument();
    });

    describe("on the way to an object", () => {
      const find = (text: string) => {
        const input = document.getElementById("resource-map-toolbar-find") as HTMLInputElement;

        fireEvent.change(input, { target: { value: text } });
        fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
      };

      it("goes to it when it has a place, and only then", () => {
        const rendered = renderBeads();

        loadUsers(...users);
        arrive();
        settle();
        scrollTo.mockClear();

        find("secret shared");
        settle();
        expect(rendered.getByTestId(placing)).toBeInTheDocument();
        expect(scrollTo).not.toHaveBeenCalled();

        arrive();
        settle();
        expect(scrollTo).toHaveBeenCalledOnce();
        expect(scrollTo).not.toHaveBeenCalledWith(0, 0);
        expect(rendered.getByTestId(secret)).toHaveAttribute("aria-current", "true");
      });

      it("goes back to the whole map when it is deleted meanwhile, to where that was", () => {
        const rendered = renderBeads();

        loadUsers(...users);
        arrive();
        settle();
        Object.assign(rendered.container.querySelector(".canvas") as HTMLElement, { scrollLeft: 30, scrollTop: 70 });

        const before = placesOf(rendered);

        find("secret shared");
        expect(rendered.getByTestId(placing)).toBeInTheDocument();
        scrollTo.mockClear();
        // Without the Secret, nothing connects them.
        loadUsers(...users.map((each) => object("Deployment", "apps/v1", each.getName())));
        settle();

        expect(rendered.queryByTestId(wholeMap)).not.toBeInTheDocument();
        expect(rendered.queryByTestId(secret)).not.toBeInTheDocument();
        expect(Object.keys(placesOf(rendered))).toHaveLength(Object.keys(before).length - 1);
        expect(scrollTo).toHaveBeenLastCalledWith(30, 70);
      });
    });

    it("shows the whole map as it was on the way back, also when it changed meanwhile", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      arrive();

      const before = placesOf(rendered);

      fireEvent.click(rendered.getByTestId(bead("web-3")), { detail: 1 });
      loadUsers(...users, user("new"));
      arrive();
      fireEvent.click(rendered.getByTestId(wholeMap));
      expect(placesOf(rendered)).toEqual(before);
      expect(rendered.getByTestId(summary)).toHaveTextContent(/placing 1$/);
      arrive();
      expect(placesOf(rendered)).toEqual({ ...before, [bead("new")]: expect.any(Array) });
    });

    it("keeps the focus on the bead that the map is narrowed down to, for the next click from the keyboard", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      arrive();
      act(() => rendered.getByTestId(secret).focus());
      fireEvent.click(rendered.getByTestId(secret), { detail: 1 });
      expect(document.body).toHaveFocus();
      arrive();
      settle();
      expect(rendered.getByTestId(secret)).toHaveFocus();
    });

    it("goes to the frame of a namespace once that is on the map", () => {
      const rendered = renderMap({ defaultStyle: "beads", maxNodes: 45 });

      load({ Deployment: users }, app("api", { namespace: "other" }), app("more", { namespace: "other" }));
      expect(rendered.getByTestId("resource-map-node-namespace:shop")).toBeInTheDocument();
      settle();
      scrollTo.mockClear();

      fireEvent.click(rendered.getByTestId("resource-map-node-namespace:shop"));
      settle();
      expect(rendered.getByTestId("resource-map-node-namespace:other")).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-frame-shop")).not.toBeInTheDocument();
      expect(scrollTo).not.toHaveBeenCalled();

      arrive();
      settle();
      expect(rendered.getByTestId("resource-map-frame-shop")).toBeInTheDocument();
      expect(scrollTo).toHaveBeenCalledOnce();
    });

    it("stays where the user scrolls to in the meantime", () => {
      const rendered = renderMap({ defaultStyle: "beads", maxNodes: 45 });

      load({ Deployment: users }, app("api", { namespace: "other" }), app("more", { namespace: "other" }));
      settle();
      scrollTo.mockClear();
      fireEvent.click(rendered.getByTestId("resource-map-node-namespace:shop"));
      fireEvent.wheel(rendered.container.querySelector(".canvas") as HTMLElement);
      arrive();
      settle();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it("fits the map that arrives when the user asked for that before, and not after another zoom", () => {
      const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
      const rendered = renderBeads();
      const contentOf = () => (rendered.container.querySelector(".content") as HTMLElement).style.width;
      const fit = () => fireEvent.click(rendered.getByText("fit_screen"));

      loadUsers(...users);
      fit();
      arrive();

      const fitted = contentOf();

      fit();
      expect(contentOf()).toBe(fitted);

      loadUsers(...users, ...["a", "b", "c", "d", "e", "f", "g", "h"].map((name) => user(name)));
      fit();
      arrive();

      const fittedAgain = contentOf();

      fit();
      expect(contentOf()).toBe(fittedAgain);

      loadUsers(...users);
      fit();
      fireEvent.click(rendered.getByText("add"));

      const { transform } = rendered.container.querySelector<HTMLElement>(".react-flow__viewport")!.style;

      arrive();
      expect(rendered.container.querySelector<HTMLElement>(".react-flow__viewport")!.style.transform).toBe(transform);
      clientWidth.mockRestore();
    });

    it("is not in the way of the cards, nor of another grouping and back", () => {
      const style = "resource-map-toolbar-style";
      const rendered = renderMap({ defaultGroupBy: "none" });
      const groupBy = (label: string) => {
        fireEvent.keyDown(rendered.getByLabelText("Group by"), { key: "ArrowDown", code: "ArrowDown" });
        fireEvent.click(rendered.getByText(label, { selector: ".Select__option, .Select__option *" }));
      };

      loadUsers(...users);
      fireEvent.click(rendered.getByTestId(style));
      expect(rendered.getByTestId(placing)).toBeInTheDocument();
      fireEvent.click(rendered.getByTestId(style));
      expect(rendered.getByTestId(secret)).toHaveClass("ResourceMapCard");
      expect(waiting).toEqual([]);

      fireEvent.click(rendered.getByTestId(style));
      arrive();

      const before = placesOf(rendered);

      groupBy("Namespace");
      // The same group is placed already, but the frame around it is new.
      groupBy("No groups");
      loadUsers(...users, user("new"));
      groupBy("Namespace");
      expect(rendered.getByTestId(placing)).toBeInTheDocument();
      groupBy("No groups");
      expect(placesOf(rendered)).toEqual(before);
      arrive();
      expect(rendered.getByTestId(bead("new"))).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-frame-shop")).not.toBeInTheDocument();
    });

    it("stops when the map is closed", () => {
      const rendered = renderBeads();

      loadUsers(...users);
      expect(waiting).toHaveLength(1);
      rendered.unmount();
      expect(waiting).toEqual([]);
    });
  });

  describe("of given objects", () => {
    const web = "resource-map-node-apps/Deployment/hidden/web";
    const secret = "resource-map-node-/Secret/hidden/web-secret";
    const ref = { kind: "Deployment", apiVersion: "apps/v1", name: "web", namespace: "hidden" };
    /** Loads the stores of the map itself. */
    const loadOwn = (...apps: Partial<Record<string, KubeObject[]>>[]) =>
      act(() => {
        runInAction(() => {
          for (const [kind, store] of Object.entries(ownStores)) {
            store.items = apps.flatMap((objects) => objects[kind] ?? []);
            store.isLoaded = true;
          }
        });
        vi.advanceTimersByTime(500);
      });

    beforeEach(() => {
      for (const kind of Object.keys(ownStores)) delete ownStores[kind];
      runInAction(() => {
        clusterContext.hasSelectedAll = false;
      });
    });

    it("loads their namespaces into stores of its own, and leaves those of the application alone", () => {
      const rendered = renderMap({ objects: [ref], expand: "related" });
      const watched = subscribeStores.mock.calls.flatMap(([watchedStores]: any) => watchedStores);

      expect(subscribeStores).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ namespaces: ["hidden"] }),
      );
      expect(watched.map(({ api }: any) => api.kind)).toEqual([
        "Deployment",
        "Pod",
        "PersistentVolumeClaim",
        "ReplicaSet",
      ]);
      for (const store of Object.values(stores)) expect(watched).not.toContain(store);

      loadOwn(app("web", { namespace: "hidden" }), app("api", { namespace: "hidden" }));

      expect(rendered.getByTestId(web)).toHaveClass("ResourceMapBead", "ok");
      expect(rendered.getByTestId(secret)).toBeInTheDocument();
      expect(rendered.getByTestId("resource-map-node-/Pod/hidden/web-abc-1")).toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-node-apps/Deployment/hidden/api")).not.toBeInTheDocument();
      expect(rendered.queryByTestId("resource-map-frame-hidden")).not.toBeInTheDocument();
      for (const store of Object.values(stores)) expect(store).toMatchObject({ items: [], isLoaded: false });
    });

    it("shows them alone by default, and a click does nothing", () => {
      const rendered = renderMap({ kinds: undefined, objects: [ref, { ...ref, name: "gone" }] });

      loadOwn(app("web", { namespace: "hidden" }));

      expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^2 objects1 to check$/);
      expect(rendered.getByTestId("resource-map-node-apps/Deployment/hidden/gone")).toHaveClass("missing");
      expect(rendered.getByTestId(web).tagName).toBe("DIV");
      expect(rendered.getByTestId(web).title).not.toContain("Click");
    });

    it("lets the object stand out whose details it is in, and opens the details of the others", () => {
      const rendered = renderMap({ objects: [ref], current: ref, expand: "related", onObjectClick: "details" });

      loadOwn(app("web", { namespace: "hidden" }));

      expect(rendered.getByTestId(web)).toHaveAttribute("aria-current", "true");
      fireEvent.click(rendered.getByTestId(web));
      expect(showDetails).not.toHaveBeenCalled();
      expect(rendered.getByLabelText("Deployment (1)")).toBeDisabled();

      expect(fireEvent.click(rendered.getByTestId(secret))).toBe(false);
      expect(showDetails).toHaveBeenCalledExactlyOnceWith("/Secret/hidden/web-secret", false);
    });

    it("leaves out what it should, also from the kinds and from what is to check", () => {
      const rendered = renderMap({
        objects: [ref],
        expand: "related",
        exclude: [
          { kind: "Secret", apiVersion: "v1", name: "web-secret", namespace: "hidden" },
          { kind: "PersistentVolumeClaim", apiVersion: "v1", name: "gone", namespace: "hidden" },
        ],
      });

      loadOwn(app("web", { namespace: "hidden", claim: "gone" }));

      expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(/^3 objects$/);
      expect(rendered.queryByTestId(secret)).not.toBeInTheDocument();
      expect(rendered.queryByLabelText("Secret (1)")).not.toBeInTheDocument();
    });

    it("does not load again when the objects come as new ones of the same names", () => {
      const props = { kinds, expand: "related" } as const;
      const [deployment, changed] = [1, 2].map(() => app("web", { namespace: "hidden" }).Deployment[0]);
      const rendered = renderMap({ ...props, objects: [deployment], current: deployment });

      rendered.rerender(<ResourceMap {...props} objects={[changed]} current={changed} />);
      expect(subscribeStores).toHaveBeenCalledOnce();
    });

    it("says of one that could not be listed that it could not be read", () => {
      const rendered = renderMap({ objects: [ref] });

      runInAction(() => {
        ownStores.Deployment.loadErrors = [new Error("forbidden")];
      });
      loadOwn();

      expect(rendered.getByTestId(web)).toHaveAccessibleName("Deployment, web, Could not be read");
      expect(rendered.getByTestId(web)).toHaveClass("unreadable", "unknown");
    });
  });

  it("follows the cluster, at most twice a second", () => {
    const rendered = renderMap();

    load(app("web"));
    act(() => {
      runInAction(() => {
        stores.Pod.contextItems = stores.Pod.contextItems.slice(1);
      });
      vi.advanceTimersByTime(400);
    });
    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent("4 objects");

    act(() => void vi.advanceTimersByTime(100));
    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent("3 objects");
  });

  it("collapses the namespaces of a map that is too large, and opens and collapses one", () => {
    const rendered = renderMap({ maxNodes: 5 });

    load(app("web"), app("api", { namespace: "other" }));

    expect(rendered.getByTestId("resource-map-node-namespace:shop")).toHaveAccessibleName("Namespace, shop, 4 objects");
    expect(rendered.queryByTestId("resource-map-frame-shop")).not.toBeInTheDocument();

    fireEvent.click(rendered.getByTestId("resource-map-node-namespace:shop"));

    expect(rendered.getByTestId("resource-map-node-apps/Deployment/shop/web")).toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-node-namespace:other")).toBeInTheDocument();

    fireEvent.click(rendered.getByTestId("resource-map-frame-shop").querySelector(".Icon") as Element);

    expect(rendered.getByTestId("resource-map-node-namespace:shop")).toBeInTheDocument();
  });

  it("does not offer to collapse an opened namespace on a map that has become small enough for all of them", () => {
    const rendered = renderMap({ maxNodes: 5 });

    load(app("web"), app("api", { namespace: "other" }));
    fireEvent.click(rendered.getByTestId("resource-map-node-namespace:shop"));
    expect(rendered.getByTestId("resource-map-toolbar-collapse-all")).toBeInTheDocument();

    load(app("web"));
    expect(rendered.getByTestId("resource-map-frame-shop").querySelector(".Icon")).toBeNull();
    expect(rendered.queryByTestId("resource-map-toolbar-collapse-all")).not.toBeInTheDocument();
  });

  it("does not offer to collapse the pods of a workload that is gone or has a single one now", () => {
    const rendered = renderMap();
    const web = app("web");
    const collapseAll = () => rendered.queryByTestId("resource-map-toolbar-collapse-all");

    load(web, app("api"));
    fireEvent.click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web"));
    expect(collapseAll()).toBeInTheDocument();

    load({ ...web, Pod: web.Pod.slice(1) }, app("api"));
    expect(rendered.getByTestId("resource-map-node-/Pod/shop/web-abc-2")).toBeInTheDocument();
    expect(collapseAll()).not.toBeInTheDocument();

    load(web, app("api"));
    expect(collapseAll()).toBeInTheDocument();

    load(app("api"));
    expect(collapseAll()).not.toBeInTheDocument();
  });

  it("offers to collapse the pods that made the map too large, although their namespace is collapsed then", () => {
    const rendered = renderMap({ maxNodes: 3 });

    load(app("web"));
    fireEvent.click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web"));
    expect(rendered.getByTestId("resource-map-node-namespace:shop")).toBeInTheDocument();

    fireEvent.click(rendered.getByTestId("resource-map-toolbar-collapse-all"));
    expect(rendered.getByTestId("resource-map-node-pods:apps/Deployment/shop/web")).toBeInTheDocument();
  });

  it("moves to a namespace that the user opens or to its beginning, and not with a change in the cluster", () => {
    const rendered = renderMap({ maxNodes: 5 });
    load(app("web"), app("api", { namespace: "other" }));
    settle();
    expect(scrollTo).toHaveBeenCalled();
    scrollTo.mockClear();

    load(app("web"), app("api", { namespace: "other" }), app("new", { namespace: "third" }));
    settle();
    expect(rendered.getByTestId("resource-map-node-namespace:third")).toBeInTheDocument();
    expect(scrollTo).not.toHaveBeenCalled();

    fireEvent.click(rendered.getByTestId("resource-map-node-namespace:third"));
    settle();
    expect(scrollTo).toHaveBeenCalledOnce();
    scrollTo.mockClear();

    fireEvent.click(rendered.getByTestId("resource-map-node-pods:apps/Deployment/third/new"));
    settle();
    expect(rendered.getByTestId("resource-map-node-/Pod/third/new-abc-1")).toBeInTheDocument();
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => {
      runInAction(() => {
        clusterContext.hasSelectedAll = false;
      });
    });
    settle();
    settle();
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
  });

  it("says how many objects it leaves out, with how many problems, and how to see them", () => {
    const rendered = renderMap({ maxNodes: 1 });

    load(app("web", { claim: "gone" }), app("api", { namespace: "other" }));
    expect(rendered.getByTestId("resource-map-summary")).toHaveTextContent(
      "9 objects, 5 not shown: hide some kinds or select fewer namespaces to see them1 with problems not shown",
    );
  });

  it("groups the objects by a label that they share, and by namespace again when the label is gone", () => {
    const rendered = renderMap({ defaultGroupBy: "label:app" });

    load(app("web"), app("api"));
    expect(rendered.getByTestId("resource-map-frame-web")).toBeInTheDocument();
    expect(rendered.getByTestId("resource-map-frame-api")).toBeInTheDocument();

    load({ Pod: [object("Pod", "v1", "alone")] });
    expect(rendered.getByTestId("resource-map-frame-shop")).toBeInTheDocument();
  });
});
