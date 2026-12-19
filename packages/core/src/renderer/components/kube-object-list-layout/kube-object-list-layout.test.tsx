/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";
import "@testing-library/jest-dom/vitest";

import { Pod } from "@freelensapp/kube-object";
import { podListLayoutColumnInjectionToken } from "@freelensapp/list-layout";
import { act, fireEvent } from "@testing-library/react";
import { observable, runInAction } from "mobx";
import appPathsStateInjectable from "../../../common/app-paths/app-paths-state.injectable";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import isTableColumnHiddenInjectable from "../../../features/user-preferences/common/is-table-column-hidden.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import watchReconnectInjectable from "../../k8s/watch-reconnect/watch-reconnect.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import searchUrlPageParamInjectable from "../input/search-url-page-param.injectable";
import kubeSelectedUrlParamInjectable from "../kube-detail-params/kube-selected-url.injectable";
import toggleKubeDetailsPaneInjectable from "../kube-detail-params/toggle-details.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { KubeObjectListLayout } from "./index";

import type { RenderResult } from "@testing-library/react";
import type { IObservableValue } from "mobx";

import type { DiRender } from "../test-utils/renderFor";
import type { PodStore } from "../workloads-pods/store";

describe("kube-object-list-layout", () => {
  let unreachable: IObservableValue<boolean>;
  let di: DiContainer;
  let render: DiRender;
  let podStore: PodStore;

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(isTableColumnHiddenInjectable, () => () => false);

    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );

    render = renderFor(di);

    di.override(subscribeStoresInjectable, () => vi.fn().mockImplementation(() => vi.fn()));
    di.override(kubeSelectedUrlParamInjectable, () => ({
      get: () => "path",
    }));
    di.override(toggleKubeDetailsPaneInjectable, () => null);
    di.override(appPathsStateInjectable, () => ({
      get: () => ({}),
    }));

    unreachable = observable.box(false);
    di.override(watchReconnectInjectable, () => ({
      schedule: () => () => {},
      connected: () => {},
      wake: () => {},
      get isClusterUnreachable() {
        return unreachable.get();
      },
    }));

    podStore = di.inject(podStoreInjectable);
  });

  describe("given pod store", () => {
    let result: RenderResult;

    it("renders", () => {
      result = render(
        <div>
          <KubeObjectListLayout
            className="Pods"
            store={podStore}
            tableId="workloads_pods"
            isConfigurable
            renderHeaderTitle="Pods"
            renderTableContents={(pod) => [<div key={pod.getName()}>{pod.getName()}</div>]}
            columns={di.injectMany(podListLayoutColumnInjectionToken)}
          />
        </div>,
      );

      expect(result.baseElement).toMatchSnapshot();
    });

    it("shows a text title of a column in a tooltip, and leaves any other title as it is", () => {
      result = render(
        <div>
          <KubeObjectListLayout
            className="Pods"
            store={podStore}
            tableId="workloads_pods"
            renderHeaderTitle="Pods"
            sortingCallbacks={{ lastSeen: (pod) => pod.getName() }}
            renderTableHeader={[
              { title: "Last Seen", id: "lastSeen", sortBy: "lastSeen" },
              { title: <span className="custom-title">Custom</span>, id: "custom" },
            ]}
            renderTableContents={(pod) => [pod.getName(), pod.getName()]}
          />
        </div>,
      );

      // The unit tests replace withTooltip with a mock that renders the
      // content of the tooltip right after the badge of WithTooltip.
      const lastSeen = result.container.querySelector('.TableHead .TableCell[id="lastSeen"]');
      const custom = result.container.querySelector('.TableHead .TableCell[id="custom"]');

      expect(lastSeen?.querySelector(".badge")).toHaveTextContent("Last Seen");
      expect(lastSeen?.querySelector(".badge")?.nextElementSibling).toHaveTextContent("Last Seen");
      expect(lastSeen?.querySelector(".sortIcon")).toBeInTheDocument();
      expect(lastSeen?.querySelector(".resize-handle")).toBeInTheDocument();
      expect(custom?.querySelector(".custom-title")).toBeInTheDocument();
      expect(custom?.querySelector(".badge")).toBeNull();
    });

    describe("given resourcename", () => {
      it("uses resourcename in search placeholder", () => {
        result = render(
          <div>
            <KubeObjectListLayout
              className="Pods"
              store={podStore}
              tableId="workloads_pods"
              isConfigurable
              renderHeaderTitle="Pods"
              renderTableContents={(pod) => [<div key={pod.getName()}>{pod.getName()}</div>]}
              resourceName="My Custom Items"
              searchFilters={[() => null]}
            />
          </div>,
        );

        expect(result.getByPlaceholderText("Search My Custom Items...")).toBeInTheDocument();
      });
    });

    it("does not filter the items again when another parameter of the URL changes", () => {
      const search = observable.box("?kube-details=path");
      const filterItems = vi.fn((pods: Pod[]) => pods);

      di.override(kubeSelectedUrlParamInjectable, () => ({
        get: () => new URLSearchParams(search.get()).get("kube-details"),
      }));
      render(
        <KubeObjectListLayout
          className="Pods"
          store={podStore}
          renderHeaderTitle="Pods"
          renderTableContents={(pod) => [pod.getName()]}
          filterItems={[filterItems]}
        />,
      );
      filterItems.mockClear();

      act(() => runInAction(() => search.set("?kube-details=path&search=nginx")));

      expect(filterItems).not.toHaveBeenCalled();
    });

    it("highlights the object of the kube-details parameter, as the store replaces or removes it", () => {
      const search = observable.box("");
      const makePod = (name: string, uid: string) =>
        new Pod({
          apiVersion: "v1",
          kind: "Pod",
          metadata: { name, namespace: "default", uid, resourceVersion: "1", selfLink: `/pods/${name}` },
        });

      di.override(kubeSelectedUrlParamInjectable, () => ({
        get: () => new URLSearchParams(search.get()).get("kube-details") ?? "",
      }));
      runInAction(() => podStore.items.replace([makePod("a", "uid-a"), makePod("b", "uid-b")]));
      const result = render(
        <KubeObjectListLayout
          className="Pods"
          store={podStore}
          items={podStore.items}
          isReady
          virtual={false}
          renderHeaderTitle="Pods"
          renderTableContents={(pod) => [<span key="pod" data-testid="pod">{`${pod.getName()} ${pod.getId()}`}</span>]}
        />,
      );
      const highlighted = () =>
        result.container.querySelector(".TableRow.selected [data-testid=pod]")?.textContent ?? null;

      expect(highlighted()).toBe(null);

      act(() => runInAction(() => search.set("?kube-details=/pods/a")));
      expect(highlighted()).toBe("a uid-a");

      act(() => runInAction(() => search.set("?kube-details=/pods/b&search=b")));
      expect(highlighted()).toBe("b uid-b");

      act(() => runInAction(() => podStore.items.replace([makePod("a", "uid-a"), makePod("b", "uid-b2")])));
      expect(highlighted()).toBe("b uid-b2");

      act(() => runInAction(() => podStore.items.replace([makePod("a", "uid-a")])));
      expect(highlighted()).toBe(null);
    });

    describe("given the real URL parameters and a search filter", () => {
      const pods = Array.from(
        { length: 10 },
        (_, index) =>
          new Pod({
            apiVersion: "v1",
            kind: "Pod",
            metadata: {
              name: index % 3 === 0 ? `worker-${index}` : `web-${index}`,
              namespace: "default",
              uid: `uid-${index}`,
              resourceVersion: "1",
              selfLink: `/pods/pod-${index}`,
            },
          }),
      );
      let searchFilter: Mock<(pod: Pod) => string>;
      let result: RenderResult;

      beforeEach(() => {
        di.unoverride(kubeSelectedUrlParamInjectable);
        runInAction(() => podStore.items.replace(pods));
        searchFilter = vi.fn((pod: Pod) => pod.getName());
        result = render(
          <KubeObjectListLayout
            className="Pods"
            store={podStore}
            items={podStore.items}
            isReady
            virtual={false}
            renderHeaderTitle="Pods"
            searchFilters={[searchFilter]}
            renderTableContents={(pod) => [
              <span key="pod" data-testid="pod">
                {pod.getName()}
              </span>,
            ]}
          />,
        );
      });

      const shownPods = () => result.queryAllByTestId("pod").map((cell) => cell.textContent);

      it("filters each object once per search", () => {
        searchFilter.mockClear();

        act(() => di.inject(searchUrlPageParamInjectable).set("worker"));

        expect(searchFilter).toHaveBeenCalledTimes(pods.length);
        expect(shownPods()).toEqual(["worker-0", "worker-3", "worker-6", "worker-9"]);
      });

      it("filters each object once per change in the store, while a search is active", () => {
        act(() => di.inject(searchUrlPageParamInjectable).set("worker"));
        searchFilter.mockClear();

        act(() => runInAction(() => podStore.items.replace(pods.slice(1))));

        expect(searchFilter).toHaveBeenCalledTimes(pods.length - 1);
        expect(shownPods()).toEqual(["worker-3", "worker-6", "worker-9"]);
      });
    });

    describe("given selectable pods, one of them disabled", () => {
      const pods = ["web-0", "web-1", "web-2", "disabled"].map(
        (name) =>
          new Pod({
            apiVersion: "v1",
            kind: "Pod",
            metadata: {
              name,
              namespace: "default",
              uid: `uid-${name}`,
              resourceVersion: "1",
              selfLink: `/pods/${name}`,
            },
          }),
      );
      let customizeTableRowProps: Mock<(pod: Pod) => { disabled: boolean }>;
      let result: RenderResult;

      beforeEach(() => {
        runInAction(() => podStore.items.replace(pods));
        customizeTableRowProps = vi.fn((pod: Pod) => ({ disabled: pod.getName() === "disabled" }));
        result = render(
          <KubeObjectListLayout
            className="Pods"
            store={podStore}
            items={podStore.items}
            isReady
            virtual={false}
            renderHeaderTitle="Pods"
            renderTableHeader={[{ title: "Name" }]}
            renderTableContents={(pod) => [pod.getName()]}
            customizeTableRowProps={customizeTableRowProps}
          />,
        );
      });

      const headerCheckbox = () => result.container.querySelector(".TableHead .TableCell.checkbox") as HTMLElement;
      const isHeaderChecked = () => (headerCheckbox().querySelector("input") as HTMLInputElement).checked;
      const rowCheckboxes = () => [...result.container.querySelectorAll<HTMLElement>(".TableRow .TableCell.checkbox")];
      const checkedRows = () =>
        rowCheckboxes()
          .map((checkbox, index) => ((checkbox.querySelector("input") as HTMLInputElement).checked ? index : -1))
          .filter((index) => index >= 0)
          .map((index) => pods[index].getName());

      it("customizes each row once while nothing is selected, and the checkbox of the head is not checked", () => {
        expect(customizeTableRowProps).toHaveBeenCalledTimes(pods.length);
        expect(isHeaderChecked()).toBe(false);
      });

      it("selects every enabled row from the checkbox of the head, and unselects them again", () => {
        fireEvent.click(headerCheckbox());

        expect(checkedRows()).toEqual(["web-0", "web-1", "web-2"]);
        expect(isHeaderChecked()).toBe(true);

        fireEvent.click(headerCheckbox());

        expect(checkedRows()).toEqual([]);
        expect(isHeaderChecked()).toBe(false);
      });

      it("checks the checkbox of the head once every enabled row is selected one by one", () => {
        const [first, second, third] = rowCheckboxes();

        fireEvent.click(first);
        fireEvent.click(second);

        expect(isHeaderChecked()).toBe(false);

        fireEvent.click(third);

        expect(checkedRows()).toEqual(["web-0", "web-1", "web-2"]);
        expect(isHeaderChecked()).toBe(true);
      });
    });

    describe("given the details of a pod open before the store loads", () => {
      const pods = Array.from(
        { length: 100 },
        (_, index) =>
          new Pod({
            apiVersion: "v1",
            kind: "Pod",
            metadata: {
              name: `pod-${String(index).padStart(3, "0")}`,
              namespace: "default",
              uid: `uid-${index}`,
              resourceVersion: "1",
              selfLink: `/pods/pod-${index}`,
            },
          }),
      );
      let result: RenderResult;

      // The drawer loads the open object on its own, so the store holds it alone until the list loads.
      beforeEach(() => {
        di.override(kubeSelectedUrlParamInjectable, () => ({ get: () => "/pods/pod-80" }));
        runInAction(() => {
          podStore.isLoaded = false;
          podStore.items.replace([pods[80]]);
        });
        result = render(
          <KubeObjectListLayout
            className="Pods"
            store={podStore}
            items={podStore.items}
            renderHeaderTitle="Pods"
            tableProps={{ virtualHeight: 200 }}
            renderTableContents={(pod) => [
              <span key="pod" data-testid="pod">
                {pod.getName()}
              </span>,
            ]}
          />,
        );
      });

      it("scrolls to the pod once the store has loaded", () => {
        act(() =>
          runInAction(() => {
            podStore.items.replace(pods);
            podStore.isLoaded = true;
          }),
        );

        expect(result.queryAllByTestId("pod").map((cell) => cell.textContent)).toContain("pod-080");
      });
    });

    describe("given loads of the store that fail", () => {
      const deniedIn = (namespace: string) => ({
        kind: "Status",
        apiVersion: "v1",
        status: "Failure",
        code: 403,
        reason: "Forbidden",
        message: `pods is forbidden: User "someone" cannot list resource "pods" in the namespace "${namespace}"`,
      });
      const listDenying =
        (...denied: string[]) =>
        async ({ namespace }: { namespace?: string } = {}) => {
          if (namespace !== undefined && denied.includes(namespace)) {
            throw deniedIn(namespace);
          }

          return [];
        };
      let list: Mock;

      const renderPods = (props: { subscribeStores?: boolean } = {}) =>
        render(
          <div>
            <KubeObjectListLayout
              className="Pods"
              store={podStore}
              tableId="workloads_pods"
              renderHeaderTitle="Pods"
              renderTableContents={(pod) => [<div key={pod.getName()}>{pod.getName()}</div>]}
              {...props}
            />
          </div>,
        );
      // As a subscription of another view would load it: the errors are the
      // store's, whoever started the load.
      const loadPods = (namespaces: string[]) =>
        act(async () => {
          await podStore.loadAll({ namespaces, onLoadFailure: () => {} });
        });

      beforeEach(() => {
        list = vi.fn(listDenying("denied", "also-denied"));
        vi.spyOn(podStore.api, "list").mockImplementation(list as typeof podStore.api.list);
      });

      it("shows no warning while the store has no load errors", async () => {
        result = renderPods();
        await loadPods(["default"]);

        expect(result.queryByTestId("kube-object-list-layout-load-errors")).not.toBeInTheDocument();
      });

      it("shows the errors of the store in a warning, as the store has them", async () => {
        result = renderPods();
        await loadPods(["default", "denied", "also-denied"]);

        const warning = result.getByTestId("kube-object-list-layout-load-errors");

        expect(podStore.loadErrors).toHaveLength(2);
        expect(warning).toBeInTheDocument();
        expect(result.container).toHaveTextContent(
          'Failed to load /api/v1/pods: pods is forbidden: User "someone" cannot list resource "pods" in the namespace "denied"',
        );
        expect(result.container).toHaveTextContent(
          'Failed to load /api/v1/pods: pods is forbidden: User "someone" cannot list resource "pods" in the namespace "also-denied"',
        );
      });

      it("hides the warning once a load succeeds", async () => {
        result = renderPods();
        await loadPods(["default", "denied"]);

        expect(result.getByTestId("kube-object-list-layout-load-errors")).toBeInTheDocument();

        await loadPods(["default"]);

        expect(result.queryByTestId("kube-object-list-layout-load-errors")).not.toBeInTheDocument();
      });

      it("shows no warning for a store it does not load itself", async () => {
        result = renderPods({ subscribeStores: false });
        await loadPods(["default", "denied"]);

        expect(podStore.loadErrors).toHaveLength(1);
        expect(result.queryByTestId("kube-object-list-layout-load-errors")).not.toBeInTheDocument();
      });
    });

    describe("given the cluster does not answer", () => {
      const renderPods = () =>
        render(
          <div>
            <KubeObjectListLayout
              className="Pods"
              store={podStore}
              tableId="workloads_pods"
              renderHeaderTitle="Pods"
              renderTableContents={(pod) => [<div key={pod.getName()}>{pod.getName()}</div>]}
            />
          </div>,
        );

      it("shows that the list may be out of date, and hides it once the cluster answers", () => {
        runInAction(() => unreachable.set(true));
        result = renderPods();

        expect(result.getByTestId("kube-object-list-layout-cluster-unreachable")).toBeInTheDocument();

        act(() => runInAction(() => unreachable.set(false)));

        expect(result.queryByTestId("kube-object-list-layout-cluster-unreachable")).not.toBeInTheDocument();
      });
    });
  });
});
