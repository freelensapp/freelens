/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createContainer, DiContainer, getInjectable } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it } from "vitest";
import { lensBuildEnvironmentInjectionToken } from "./environment-token";

describe("environment-token coverage tests", () => {
  let di: DiContainer;

  beforeEach(() => {
    di = createContainer("irrelevant");
  });

  it("should be able to specify a build environment", () => {
    di.register(
      getInjectable({
        id: "some-id",
        instantiate: () => "some-value",
        injectionToken: lensBuildEnvironmentInjectionToken,
      }),
    );

    expect(di.inject(lensBuildEnvironmentInjectionToken)).toBe("some-value");
  });
});
