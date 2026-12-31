/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { getAppliedPrometheusSettings, getPrometheusServiceSource } from "./prometheus-service-source";

import type { ClusterPrometheusPreferences } from "../cluster-types";

const address = { namespace: "vm", service: "vmselect", port: 8481, prefix: "/select/0/prometheus", https: true };
const directUrl = {
  namespace: "",
  service: "",
  port: 0,
  prefix: "",
  directUrl: "https://prometheus.example.com",
  bearerToken: "some-token",
};

describe("the source of the Prometheus service", () => {
  it.each<[string, string | undefined, ClusterPrometheusPreferences["prometheus"], string, string]>([
    ["Auto Detect", undefined, undefined, "lookup", "none"],
    ["Auto Detect and a stored address", undefined, address, "lookup", "none"],
    ["Auto Detect and a stored direct URL", undefined, directUrl, "lookup", "none"],
    ["a chosen provider", "operator", undefined, "lookup", "lookup"],
    ["a chosen provider and an address", "operator", address, "address", "address"],
    ["a chosen provider and a direct URL stored for OpenShift", "operator", directUrl, "lookup", "lookup"],
    ["OpenShift", "openshift", undefined, "lookup", "lookup"],
    ["OpenShift and an address", "openshift", address, "address", "address"],
    ["OpenShift and only a direct URL", "openshift", directUrl, "address", "address"],
  ])("with %s", (_, type, prometheus, withAutoDetection, withoutAutoDetection) => {
    const preferences = { prometheus, prometheusProvider: type ? { type } : undefined };

    expect(getPrometheusServiceSource(preferences, true)).toBe(withAutoDetection);
    expect(getPrometheusServiceSource(preferences, false)).toBe(withoutAutoDetection);
    expect(getAppliedPrometheusSettings(preferences)).toEqual(withAutoDetection === "address" ? prometheus : undefined);
  });

  it("applies the direct URL and the token stored next to an address only to OpenShift", () => {
    const prometheus = { ...address, directUrl: "https://prometheus.example.com", bearerToken: "some-token" };

    expect(getAppliedPrometheusSettings({ prometheus, prometheusProvider: { type: "openshift" } })).toEqual(prometheus);
    expect(getAppliedPrometheusSettings({ prometheus, prometheusProvider: { type: "operator" } })).toEqual(address);
  });
});
