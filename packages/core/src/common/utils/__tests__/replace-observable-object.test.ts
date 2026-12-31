/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { autorun, observable, toJS } from "mobx";
import { describe, expect, it, vi } from "vitest";
import { replaceObservableObject } from "../replace-observable-object";

describe("replaceObservableObject", () => {
  it("adds, changes and removes values", () => {
    const target = observable.object<Record<string, unknown>>({ kept: 1, changed: { type: "lens" }, removed: true });

    replaceObservableObject(target, { kept: 1, changed: { type: "mimir" }, added: ["a"], empty: undefined });

    expect(toJS(target)).toStrictEqual({ kept: 1, changed: { type: "mimir" }, added: ["a"], empty: undefined });
  });

  it("tells about a changed value, and not about one that is equal", () => {
    const target = observable.object<Record<string, unknown>>({
      provider: { type: "mimir" },
      namespaces: ["a"],
      seen: 1,
    });
    const equal = vi.fn();
    const changed = vi.fn();
    const dispose = [autorun(() => equal(target.provider, target.namespaces)), autorun(() => changed(target.seen))];

    replaceObservableObject(target, { provider: { type: "mimir" }, namespaces: ["a"], seen: 2 });

    expect(equal).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith(2);

    replaceObservableObject(target, { provider: { type: "mimir" }, namespaces: ["a", "b"], seen: 2 });

    expect(equal).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalledTimes(2);
    dispose.forEach((stop) => stop());
  });
});
