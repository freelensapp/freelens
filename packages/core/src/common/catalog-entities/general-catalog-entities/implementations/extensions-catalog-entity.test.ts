/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../../renderer/getDiForUnitTesting";
import { generalCatalogEntityInjectionToken } from "../general-catalog-entity-injection-token";
import extensionsCatalogEntityInjectable from "./extensions-catalog-entity.injectable";

describe("the Extensions entity of the catalog", () => {
  it("is a general entity that opens the extensions page", () => {
    const di = getDiForUnitTesting();
    const entity = di.inject(extensionsCatalogEntityInjectable);

    expect(di.injectMany(generalCatalogEntityInjectionToken)).toContain(entity);
    expect(entity.getName()).toBe("Extensions");
    expect(entity.spec.path).toBe("/extensions");
  });
});
