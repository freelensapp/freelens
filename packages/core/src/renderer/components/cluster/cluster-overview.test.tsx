/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { kubeEventApiInjectable } from "@freelensapp/kube-api-specifics";
import { KubeEvent } from "@freelensapp/kube-object";
import { act, fireEvent } from "@testing-library/react";
import { computed } from "mobx";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import enabledMetricsInjectable from "../../api/catalog/entity/metrics-enabled.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import watchReconnectInjectable from "../../k8s/watch-reconnect/watch-reconnect.injectable";
import kubeWatchApiInjectable from "../../kube-watch-api/kube-watch-api.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import eventStoreInjectable from "../events/store.injectable";
import kubeSelectedUrlParamInjectable from "../kube-detail-params/kube-selected-url.injectable";
import toggleKubeDetailsPaneInjectable from "../kube-detail-params/toggle-details.injectable";
import namespaceStoreInjectable from "../namespaces/store.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { ClusterOverview } from "./cluster-overview";

import type { KubeEventApi } from "@freelensapp/kube-api";

import type { DiContainer } from "@ogre-tools/injectable";
import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";

import type { EventStore } from "../events/store";

vi.mock("./cluster-info-strip", () => ({
  ClusterInfoStrip: () => <div data-testid="cluster-info-strip" />,
}));

const gone = { kind: "Status", code: 410, message: "The provided continue parameter is too old" };

const warning = new KubeEvent({
  apiVersion: "v1",
  kind: "Event",
  metadata: {
    name: "not-ready",
    namespace: "default",
    resourceVersion: "1",
    uid: "not-ready-uid",
    selfLink: "/api/v1/namespaces/default/events/not-ready",
  },
  type: "Warning",
  reason: "NodeNotReady",
  message: "Node worker-1 is not ready",
  involvedObject: {
    apiVersion: "v1",
    kind: "Node",
    name: "worker-1",
    namespace: "",
    resourceVersion: "1",
    uid: "worker-1",
    fieldPath: "",
  },
});

const loadedStore = (kind: string, items: unknown[] = []) =>
  ({
    api: { kind, isNamespaced: false, apiBase: `/api/v1/${kind}` },
    isLoaded: true,
    items,
    loadAll: async () => [],
    subscribe: () => () => {},
  }) as never;

describe("<ClusterOverview />", () => {
  let di: DiContainer;
  let result: RenderResult;
  let eventStore: EventStore;
  let eventApi: KubeEventApi;
  let list: Mock;
  let watch: Mock;
  let namespaces: { getName: () => string }[];

  beforeEach(() => {
    di = getDiForUnitTesting();
    namespaces = [{ getName: () => "default" }];

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(clusterFrameContextForNamespacedResourcesInjectable, () => ({
      allNamespaces: ["default"],
      contextNamespaces: ["default"],
      hasSelectedAll: true,
      isLoadingAll: (namespaces) => namespaces.length > 0,
      isGlobalWatchEnabled: () => true,
    }));
    di.override(subscribeStoresInjectable, (di) => di.inject(kubeWatchApiInjectable).subscribeStores);
    di.override(watchReconnectInjectable, () => ({
      schedule: () => () => {},
      connected: () => {},
      wake: () => {},
      isClusterUnreachable: false,
    }));
    di.override(enabledMetricsInjectable, () => computed(() => false));
    di.override(activeThemeInjectable, () => computed(() => ({ type: "dark" })) as never);
    di.override(apiManagerInjectable, () => ({ lookupApiLink: () => "/api/v1/nodes/worker-1" }) as never);
    di.override(kubeSelectedUrlParamInjectable, () => ({ get: () => "" }) as never);
    di.override(toggleKubeDetailsPaneInjectable, () => () => {});
    di.override(namespaceStoreInjectable, () => loadedStore("Namespace", namespaces));
    di.override(nodeStoreInjectable, () => loadedStore("Node"));
    di.override(podStoreInjectable, () => loadedStore("Pod"));

    eventStore = di.inject(eventStoreInjectable);
    eventApi = di.inject(kubeEventApiInjectable);
    list = vi.fn(async () => {
      eventApi.setResourceVersion("", "1");

      return [warning];
    });
    watch = vi.fn(() => () => {});
    vi.spyOn(eventApi, "list").mockImplementation(list as typeof eventApi.list);
    vi.spyOn(eventApi, "watch").mockImplementation(watch as typeof eventApi.watch);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const renderPage = () =>
    act(async () => {
      result = renderFor(di)(<ClusterOverview />);
    });
  const reloadEvents = () =>
    act(async () => {
      await eventStore.loadAll();
    });

  it("shows the spinner while the events load for the first time", async () => {
    list.mockImplementation(() => new Promise(() => {}));
    await renderPage();

    expect(result.container.querySelector(".Spinner")).toBeInTheDocument();
    expect(result.queryByTestId("cluster-issues-load-error")).not.toBeInTheDocument();
  });

  it("shows the warnings once the events are loaded", async () => {
    await renderPage();

    expect(result.container).toHaveTextContent("Warnings: 1");
    expect(result.queryByTestId("cluster-issues-load-error")).not.toBeInTheDocument();
  });

  describe("given the events could not be loaded when the page opened", () => {
    beforeEach(async () => {
      list.mockRejectedValue(gone);
      await renderPage();
    });

    it("shows why, instead of the spinner", () => {
      expect(result.getByTestId("cluster-issues-load-error")).toHaveTextContent(
        "Failed to load /api/v1/events: The provided continue parameter is too old",
      );
      expect(result.container.querySelector(".Spinner")).not.toBeInTheDocument();
    });

    it("does not say that there are no issues", () => {
      expect(result.queryByText("No issues found")).not.toBeInTheDocument();
    });

    it("shows the rest of the page", () => {
      expect(result.getByTestId("cluster-info-strip")).toBeInTheDocument();
    });

    it("does not load the events again by itself forever", async () => {
      const { length } = list.mock.calls;

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(list.mock.calls).toHaveLength(length);
    });
  });

  describe("given neither the events nor the namespaces could be loaded", () => {
    beforeEach(async () => {
      namespaces = [];
      list.mockRejectedValue(gone);
      await renderPage();
    });

    it("shows why the events could not be loaded", () => {
      expect(result.getByTestId("cluster-issues-load-error")).toHaveTextContent(
        "Failed to load /api/v1/events: The provided continue parameter is too old",
      );
      expect(result.queryByText("No issues found")).not.toBeInTheDocument();
    });

    it("shows the error again when trying again fails", async () => {
      await act(async () => {
        fireEvent.click(result.getByText("Retry"));
      });

      expect(result.getByTestId("cluster-issues-load-error")).toHaveTextContent(
        "Failed to load /api/v1/events: The provided continue parameter is too old",
      );
      expect(result.queryByText("No issues found")).not.toBeInTheDocument();
    });
  });

  describe("given a later load of the events fails", () => {
    beforeEach(async () => {
      await renderPage();
      list.mockRejectedValue(gone);
      await reloadEvents();
    });

    it("shows why, instead of the spinner", () => {
      expect(result.getByTestId("cluster-issues-load-error")).toHaveTextContent(
        "Failed to load /api/v1/events: The provided continue parameter is too old",
      );
      expect(result.container.querySelector(".Spinner")).not.toBeInTheDocument();
    });

    it("shows the spinner while it tries again", async () => {
      list.mockImplementation(() => new Promise(() => {}));
      await act(async () => {
        fireEvent.click(result.getByText("Retry"));
      });

      expect(result.container.querySelector(".Spinner")).toBeInTheDocument();
      expect(result.queryByTestId("cluster-issues-load-error")).not.toBeInTheDocument();
    });

    it("shows the error again when trying again fails", async () => {
      await act(async () => {
        fireEvent.click(result.getByText("Retry"));
      });

      expect(result.getByTestId("cluster-issues-load-error")).toBeInTheDocument();
    });

    it("shows the warnings and watches the events again when trying again succeeds", async () => {
      watch.mockClear();
      list.mockResolvedValue([warning]);
      await act(async () => {
        fireEvent.click(result.getByText("Retry"));
      });

      expect(result.container).toHaveTextContent("Warnings: 1");
      expect(result.queryByTestId("cluster-issues-load-error")).not.toBeInTheDocument();
      expect(watch).toHaveBeenCalledOnce();
    });
  });
});
