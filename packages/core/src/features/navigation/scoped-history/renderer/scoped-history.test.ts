/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createMemoryHistory, createObservableHistory, createPath, matchPath } from "@freelensapp/routing";
import { beforeEach, describe, expect, it } from "vitest";
import { ScopedHistory } from "./scoped-history";

import type { MemoryHistory, ObservableHistory } from "@freelensapp/routing";

const isNotClusterView = (location: { pathname: string }) =>
  !matchPath(location.pathname, { path: "/cluster/:clusterId" });

describe("ScopedHistory", () => {
  let memoryHistory: MemoryHistory;
  let observableHistory: ObservableHistory<unknown>;
  let scopedHistory: ScopedHistory;

  const currentPath = () => createPath(memoryHistory.location);

  const state = () => ({
    canGoBack: scopedHistory.canGoBack.get(),
    canGoForward: scopedHistory.canGoForward.get(),
  });

  describe("in a cluster frame", () => {
    beforeEach(() => {
      memoryHistory = createMemoryHistory({ initialEntries: ["/overview"] });
      observableHistory = createObservableHistory(memoryHistory);
      scopedHistory = new ScopedHistory(observableHistory, () => true);
    });

    it("has nowhere to go from the first page", () => {
      expect(state()).toEqual({ canGoBack: false, canGoForward: false });
    });

    describe("given pages visited after the first one", () => {
      beforeEach(() => {
        observableHistory.push("/pods");
        observableHistory.push("/pods?kube-details=pod-1");
      });

      it("can go back but not forward from the last page", () => {
        expect(state()).toEqual({ canGoBack: true, canGoForward: false });
      });

      it("goes back through the pages, the parameters of the details included, to the first one", () => {
        scopedHistory.go("back");
        expect(currentPath()).toBe("/pods");
        expect(state()).toEqual({ canGoBack: true, canGoForward: true });

        scopedHistory.go("back");
        expect(currentPath()).toBe("/overview");
        expect(state()).toEqual({ canGoBack: false, canGoForward: true });
      });

      it("does not go back from the first page", () => {
        scopedHistory.go("back");
        scopedHistory.go("back");
        scopedHistory.go("back");

        expect(currentPath()).toBe("/overview");
      });

      it("goes forward again to the last page and stops there", () => {
        scopedHistory.go("back");
        scopedHistory.go("back");
        scopedHistory.go("forward");
        scopedHistory.go("forward");
        scopedHistory.go("forward");

        expect(currentPath()).toBe("/pods?kube-details=pod-1");
        expect(state()).toEqual({ canGoBack: true, canGoForward: false });
      });

      it("moves by pushing the page, so that the browser history only grows", () => {
        const before = memoryHistory.index;

        scopedHistory.go("back");

        expect(memoryHistory.index).toBe(before + 1);
      });

      it("drops the pages ahead when a new page is visited after going back", () => {
        scopedHistory.go("back");
        scopedHistory.go("back");
        observableHistory.push("/deployments");

        expect(state()).toEqual({ canGoBack: true, canGoForward: false });

        scopedHistory.go("back");
        expect(currentPath()).toBe("/overview");
      });

      it("replaces the current page when the location is replaced", () => {
        observableHistory.replace("/pods?kube-details=pod-2");

        scopedHistory.go("back");
        expect(currentPath()).toBe("/pods");

        scopedHistory.go("forward");
        expect(currentPath()).toBe("/pods?kube-details=pod-2");
        expect(state()).toEqual({ canGoBack: true, canGoForward: false });
      });

      it("follows a step back of the browser history to a page it knows", () => {
        memoryHistory.back();

        expect(currentPath()).toBe("/pods");
        expect(state()).toEqual({ canGoBack: true, canGoForward: true });
      });

      it("ignores the same page pushed again and taken back, as navigate does", () => {
        observableHistory.push("/pods?kube-details=pod-1");
        memoryHistory.back();

        expect(state()).toEqual({ canGoBack: true, canGoForward: false });

        scopedHistory.go("back");
        expect(currentPath()).toBe("/pods");
      });

      it("stops following the history once disposed", () => {
        scopedHistory.dispose();
        observableHistory.push("/nodes");
        scopedHistory.go("back");

        expect(currentPath()).toBe("/pods");
      });
    });
  });

  describe("in the root frame", () => {
    beforeEach(() => {
      memoryHistory = createMemoryHistory({ initialEntries: ["/welcome"] });
      observableHistory = createObservableHistory(memoryHistory);
      scopedHistory = new ScopedHistory(observableHistory, isNotClusterView);

      observableHistory.push("/catalog");
      observableHistory.push("/cluster/cluster-a");
      observableHistory.push("/cluster/cluster-b");
      observableHistory.push("/preferences/app");
    });

    it("goes back past the clusters, without opening one", () => {
      scopedHistory.go("back");
      expect(currentPath()).toBe("/catalog");

      scopedHistory.go("back");
      expect(currentPath()).toBe("/welcome");
      expect(state()).toEqual({ canGoBack: false, canGoForward: true });
    });

    it("goes forward past the clusters, without opening one", () => {
      scopedHistory.go("back");
      scopedHistory.go("forward");

      expect(currentPath()).toBe("/preferences/app");
      expect(state()).toEqual({ canGoBack: true, canGoForward: false });
    });

    it("neither goes back nor forward while it shows a cluster", () => {
      scopedHistory.go("back");
      observableHistory.push("/cluster/cluster-a");

      expect(state()).toEqual({ canGoBack: false, canGoForward: false });

      scopedHistory.go("back");
      scopedHistory.go("forward");
      expect(currentPath()).toBe("/cluster/cluster-a");
    });

    it("counts the catalog left for a cluster and opened again as one page", () => {
      observableHistory.push("/catalog");
      observableHistory.push("/cluster/cluster-a");
      observableHistory.push("/catalog");

      scopedHistory.go("back");
      expect(currentPath()).toBe("/preferences/app");
    });

    it("starts with no page when it starts on a cluster", () => {
      memoryHistory = createMemoryHistory({ initialEntries: ["/cluster/cluster-a"] });
      observableHistory = createObservableHistory(memoryHistory);
      scopedHistory = new ScopedHistory(observableHistory, isNotClusterView);

      expect(state()).toEqual({ canGoBack: false, canGoForward: false });

      observableHistory.push("/catalog");
      expect(state()).toEqual({ canGoBack: false, canGoForward: false });
    });

    it("records a page that replaces the view of a cluster as a new page", () => {
      scopedHistory.go("back");
      observableHistory.push("/cluster/cluster-a");
      observableHistory.replace("/welcome");

      scopedHistory.go("back");
      expect(currentPath()).toBe("/catalog");
    });
  });
});
