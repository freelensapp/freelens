/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createMemoryHistory, createObservableHistory, createPath, searchParamsOptions } from "@freelensapp/routing";
import { describe, expect, it } from "vitest";
import { PageParam } from "../../../navigation/page-param";
import { FilterType, PageFiltersStore } from "../page-filters/store";

// The search of a list as the host wires it: the parameter of `search-url-page-param.injectable.ts` over the
// observable history of the frame, and the store of the page filters that follows it. `updates` records every change
// of the history in the order the history makes them, what a user goes through with Back and Forward: it listens
// before the observable history does, so an entry pushed while a change is handled comes after that change.
const makeList = (initialEntries: string[]) => {
  const history = createMemoryHistory({ initialEntries });
  const updates: string[] = [];

  history.listen(({ action, location }) => updates.push(`${action} ${createPath(location)}`));

  const observableHistory = createObservableHistory(history, { searchParams: searchParamsOptions });
  const searchUrlParam = new PageParam<string>({ history: observableHistory }, { name: "search", defaultValue: "" });
  const pageFiltersStore = new PageFiltersStore({ searchUrlParam });

  return { history, observableHistory, searchUrlParam, pageFiltersStore, updates };
};

describe("the search of a list in the history", () => {
  it("adds one entry for a search", () => {
    const { searchUrlParam, updates } = makeList(["/overview", "/namespaces"]);

    searchUrlParam.set("kube");

    expect(updates).toEqual(["PUSH /namespaces?search=kube"]);
  });

  it("goes with one Back", () => {
    const { history, searchUrlParam, pageFiltersStore } = makeList(["/overview", "/namespaces"]);

    searchUrlParam.set("kube");
    history.back();

    expect(createPath(history.location)).toBe("/namespaces");
    expect(pageFiltersStore.activeFilters).toEqual([]);
  });

  it("adds no entry while a Back takes it away, so that Forward brings it back", () => {
    const { history, searchUrlParam, pageFiltersStore, updates } = makeList(["/overview", "/namespaces"]);

    searchUrlParam.set("kube");

    // As many presses as it takes for the search to go, three at most.
    for (let press = 1; press <= 3 && searchUrlParam.get(); press++) {
      history.back();
    }

    expect(updates.slice(updates.indexOf("POP /namespaces"))).toEqual(["POP /namespaces"]);

    history.forward();

    expect(createPath(history.location)).toBe("/namespaces?search=kube");
    expect(pageFiltersStore.activeFilters).toEqual([{ type: FilterType.SEARCH, value: "kube" }]);
  });

  it("adds no entry while a Back brings back a search that the sort of a column follows", () => {
    const { history, observableHistory, searchUrlParam, pageFiltersStore, updates } = makeList([
      "/overview",
      "/namespaces",
    ]);
    // The sort of a table, written after the search when a column is clicked in a list with a search.
    const sortByUrlParam = new PageParam<string>({ history: observableHistory }, { name: "sortBy" });

    searchUrlParam.set("kube");
    sortByUrlParam.set("name");
    searchUrlParam.set("kubes");
    history.back();

    expect(updates.slice(updates.indexOf("POP /namespaces?search=kube&sortBy=name"))).toEqual([
      "POP /namespaces?search=kube&sortBy=name",
    ]);
    expect(pageFiltersStore.activeFilters).toEqual([{ type: FilterType.SEARCH, value: "kube" }]);

    history.forward();

    expect(createPath(history.location)).toBe("/namespaces?sortBy=name&search=kubes");
  });

  it("adds one entry when another page opens from a list with a search", () => {
    const { observableHistory, searchUrlParam, updates } = makeList(["/overview", "/namespaces"]);

    searchUrlParam.set("kube");
    observableHistory.push("/nodes");

    expect(updates.slice(updates.indexOf("PUSH /nodes"))).toEqual(["PUSH /nodes"]);
  });
});
