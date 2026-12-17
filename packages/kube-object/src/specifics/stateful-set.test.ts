/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { StatefulSet } from "./stateful-set";

import type { StatefulSetSpec } from "./stateful-set";

const statefulSet = (spec: Partial<StatefulSetSpec> = {}) =>
  new StatefulSet({
    apiVersion: "apps/v1",
    kind: "StatefulSet",
    metadata: {
      name: "db",
      namespace: "default",
      resourceVersion: "1",
      uid: "db",
      selfLink: "/apis/apps/v1/namespaces/default/statefulsets/db",
    },
    spec: {
      serviceName: "db",
      replicas: 2,
      selector: { matchLabels: { app: "db" } },
      template: { metadata: { labels: { app: "db" } }, spec: { containers: [{ name: "db" }] } },
      volumeClaimTemplates: [],
      ...spec,
    },
  });

describe("StatefulSet", () => {
  describe("getPersistentVolumeClaimRetentionPolicy()", () => {
    it("returns both fields of the policy", () => {
      expect(
        statefulSet({
          persistentVolumeClaimRetentionPolicy: { whenDeleted: "Delete", whenScaled: "Retain" },
        }).getPersistentVolumeClaimRetentionPolicy(),
      ).toStrictEqual({ whenDeleted: "Delete", whenScaled: "Retain" });
    });

    it("defaults an unset field to Retain", () => {
      expect(
        statefulSet({
          persistentVolumeClaimRetentionPolicy: { whenScaled: "Delete" },
        }).getPersistentVolumeClaimRetentionPolicy(),
      ).toStrictEqual({ whenDeleted: "Retain", whenScaled: "Delete" });
    });

    it("defaults both fields to Retain without a policy", () => {
      expect(statefulSet().getPersistentVolumeClaimRetentionPolicy()).toStrictEqual({
        whenDeleted: "Retain",
        whenScaled: "Retain",
      });
    });
  });

  describe("getStartOrdinal()", () => {
    it("returns the start of the ordinals", () => {
      expect(statefulSet({ ordinals: { start: 5 } }).getStartOrdinal()).toBe(5);
    });

    it("returns 0 without ordinals", () => {
      expect(statefulSet().getStartOrdinal()).toBe(0);
    });
  });
});
