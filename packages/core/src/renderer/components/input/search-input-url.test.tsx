/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createPath, historyInjectionToken, observableHistoryInjectionToken } from "@freelensapp/routing";
import { describe, expect, it } from "vitest";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { FilterType } from "../item-object-list/page-filters/store";
import pageFiltersStoreInjectable from "../item-object-list/page-filters/store.injectable";
import { renderFor } from "../test-utils/renderFor";
import persistentSearchStoreInjectable from "./persistent-search-store.injectable";
import { SearchInputUrl } from "./search-input-url";

import type { MemoryHistory } from "@freelensapp/routing";

describe("<SearchInputUrl />", () => {
  it("puts the search it keeps for the list into the address it was opened at, without a new entry", () => {
    const di = getDiForUnitTesting();
    const history = di.inject(historyInjectionToken) as MemoryHistory;
    const updates: string[] = [];

    di.inject(observableHistoryInjectionToken).push("/namespaces");
    // The search typed in this list the last time it was shown, with no namespace and no linked search.
    di.inject(persistentSearchStoreInjectable).setValue("global:Search Namespaces...", "kube");
    history.listen(({ action, location }) => updates.push(`${action} ${createPath(location)}`));

    renderFor(di)(<SearchInputUrl placeholder="Search Namespaces..." />);

    expect(updates).toEqual(["REPLACE /namespaces?search=kube"]);
  });

  it("keeps the linked search in the address, the filter of the list and the input through a Back", () => {
    const di = getDiForUnitTesting();
    const history = di.inject(historyInjectionToken) as MemoryHistory;
    const observableHistory = di.inject(observableHistoryInjectionToken);
    const persistentSearchStore = di.inject(persistentSearchStoreInjectable);

    // The linked search, one search for every list, set to `local` in this list.
    persistentSearchStore.setEnabled(true);
    persistentSearchStore.setValue("global:linked", "local");
    observableHistory.push("/namespaces");
    observableHistory.push("/namespaces?search=local");

    const pageFiltersStore = di.inject(pageFiltersStoreInjectable);
    const result = renderFor(di)(<SearchInputUrl placeholder="Search Namespaces..." />);

    history.back();

    expect(createPath(history.location)).toBe("/namespaces?search=local");
    expect(pageFiltersStore.getValues(FilterType.SEARCH)).toEqual(["local"]);
    expect(result.container.querySelector("input")?.value).toBe("local");
  });
});

describe("<SearchInputUrl /> saved searches", () => {
  it("saves, applies and deletes a pinned search for the current view", async () => {
    const { fireEvent, screen } = await import("@testing-library/react");
    const { act } = await import("@testing-library/react");
    const di = getDiForUnitTesting();
    const userPreferencesState = di.inject(userPreferencesStateInjectable);
    const { container } = renderFor(di)(<SearchInputUrl placeholder="Search Pods..." />);

    const input = container.querySelector("input")!;

    act(() => {
      fireEvent.change(input, { target: { value: "app=nginx" } });
    });

    // open the saved-searches dropdown and save the current query
    fireEvent.click(container.querySelector("#saved-searches-toggle")!);
    fireEvent.click(screen.getByText("Save current search"));

    expect(userPreferencesState.savedSearches.get("Search Pods...")).toEqual(["app=nginx"]);

    // clear, then apply the saved search from the dropdown
    act(() => {
      fireEvent.change(input, { target: { value: "" } });
    });

    fireEvent.click(container.querySelector("#saved-searches-toggle")!);
    fireEvent.click(screen.getByText("app=nginx"));

    expect(container.querySelector("input")?.value).toBe("app=nginx");

    // delete it
    fireEvent.click(container.querySelector("#saved-searches-toggle")!);
    fireEvent.click(screen.getByText("app=nginx").closest("li")!.querySelector(".Icon, i, svg")!);

    expect(userPreferencesState.savedSearches.get("Search Pods...")).toEqual([]);
  });
});
