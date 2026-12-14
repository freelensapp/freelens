/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createMemoryHistory, createObservableHistory, createPath, searchParamsOptions } from "@freelensapp/routing";
import { describe, expect, it } from "vitest";
import { PageParam } from "./page-param";

// A parameter of the address as the host makes one, over the observable history of a frame. `updates` records every
// change of the history in the order the history makes them: it listens before the observable history does.
const makeParam = (initialEntries: string[]) => {
  const history = createMemoryHistory({ initialEntries });
  const updates: string[] = [];

  history.listen(({ action, location }) => updates.push(`${action} ${createPath(location)}`));

  const param = new PageParam<string>(
    { history: createObservableHistory(history, { searchParams: searchParamsOptions }) },
    { name: "search", defaultValue: "" },
  );

  return { history, param, updates };
};

describe("PageParam.set", () => {
  it("adds no entry to the history for the value the address already holds", () => {
    const { param, updates } = makeParam(["/namespaces", "/namespaces?search=kube"]);

    param.set("kube");

    expect(updates).toEqual([]);
  });

  it("adds no entry for the value the address already holds before another parameter", () => {
    const { param, updates } = makeParam(["/namespaces", "/namespaces?search=kube&sortBy=name"]);

    param.set("kube");

    expect(updates).toEqual([]);
  });

  it("takes the parameter out of the address in one entry when the value is emptied", () => {
    const { history, param, updates } = makeParam(["/namespaces", "/namespaces?search=kube"]);

    param.set("");

    expect(updates).toEqual(["PUSH /namespaces"]);
    expect(history.index).toBe(2);
    expect(param.get()).toBe("");
  });

  it("adds no entry for an empty value when the address holds none", () => {
    const { param, updates } = makeParam(["/namespaces"]);

    param.set("");

    expect(updates).toEqual([]);
  });
});
