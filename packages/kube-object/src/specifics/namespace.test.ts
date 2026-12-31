/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { Namespace } from "./namespace";

function getDummyNamespace(metadata: Record<string, unknown> = {}): Namespace {
  return new Namespace({
    apiVersion: "v1",
    kind: "Namespace",
    metadata: {
      uid: "1",
      name: "test",
      resourceVersion: "v1",
      selfLink: "/api/v1/namespaces/test",
      ...metadata,
    },
    status: { phase: "Active" },
  } as never);
}

describe("Namespace.getStatus", () => {
  it("returns the phase when not being deleted", () => {
    expect(getDummyNamespace().getStatus()).toBe("Active");
  });

  it("returns Terminating when deletionTimestamp is set without finalizers", () => {
    const namespace = getDummyNamespace({ deletionTimestamp: "2026-12-23T00:00:00Z" });

    expect(namespace.getStatus()).toBe("Terminating");
  });

  it("returns Finalizing when deletionTimestamp is set with finalizers", () => {
    const namespace = getDummyNamespace({
      deletionTimestamp: "2026-12-23T00:00:00Z",
      finalizers: ["kubernetes"],
    });

    expect(namespace.getStatus()).toBe("Finalizing");
  });
});
