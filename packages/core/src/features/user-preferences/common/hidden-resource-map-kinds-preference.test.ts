/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import userPreferenceDescriptorsInjectable from "./preference-descriptors.injectable";

import type { PreferenceDescriptors } from "./preference-descriptors.injectable";

describe("the preference of the hidden kinds of the resource maps", () => {
  let descriptor: PreferenceDescriptors["hiddenResourceMapKinds"];

  beforeEach(() => {
    descriptor = getDiForUnitTesting().inject(userPreferenceDescriptorsInjectable).hiddenResourceMapKinds;
  });

  it("keeps the kinds of each map across a restart, also of one that this version does not have", () => {
    const hidden = new Map([
      ["workloads", new Set(["/Pod", "example.com/Release"])],
      ["some-later-map", new Set(["/Secret"])],
    ]);

    expect(descriptor.fromStore(JSON.parse(JSON.stringify(descriptor.toStore(hidden))))).toEqual(hidden);
  });

  it("stores nothing when nothing is hidden", () => {
    expect(descriptor.fromStore(undefined)).toEqual(new Map());
    expect(descriptor.toStore(new Map([["workloads", new Set<string>()]]))).toBeUndefined();
  });

  it.each([null, "workloads", 1, { workloads: ["/Pod"] }, [null, "workloads", ["workloads"], ["workloads", "/Pod"]]])(
    "hides nothing for %j",
    (stored) => {
      expect(descriptor.fromStore(stored as never)).toEqual(new Map());
    },
  );

  it("keeps what is right next to what is broken", () => {
    const stored = [
      ["workloads", ["/Pod", 1, null, { kind: "Secret" }]],
      [1, ["/Pod"]],
      ["network", ["/Service"]],
    ];

    expect(descriptor.fromStore(stored as never)).toEqual(
      new Map([
        ["workloads", new Set(["/Pod"])],
        ["network", new Set(["/Service"])],
      ]),
    );
  });
});
