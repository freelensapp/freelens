/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import {
  getResourceAliases,
  getShortNamesFrom,
  matchesCommandOption,
  withExactAliasMatchesFirst,
} from "./command-matching";

import type { KubeApiResource } from "../../../common/rbac";
import type { CommandOption } from "./command-matching";

const kubeApiResource = (resource: Partial<KubeApiResource> & Pick<KubeApiResource, "apiName" | "group">) => ({
  kind: "SomeKind",
  version: "v1",
  namespaced: true,
  ...resource,
});

const option = (label: string, aliases: string[] = []): CommandOption => ({ label, value: { aliases } });

const matches = (command: CommandOption, input: string) =>
  matchesCommandOption({ label: command.label, value: "", data: command }, input);

describe("command palette matching", () => {
  describe("getShortNamesFrom", () => {
    const getShortNames = getShortNamesFrom([
      kubeApiResource({ apiName: "deployments", group: "apps", shortNames: ["deploy"] }),
      kubeApiResource({ apiName: "certificates", group: "cert-manager.io", version: "v1", shortNames: ["cert"] }),
      kubeApiResource({ apiName: "certificates", group: "cert-manager.io", version: "v1beta1", shortNames: ["certs"] }),
      kubeApiResource({ apiName: "events", group: "", shortNames: ["ev"] }),
      kubeApiResource({ apiName: "events", group: "events.k8s.io" }),
      kubeApiResource({ apiName: "leases", group: "coordination.k8s.io" }),
    ]);

    it("returns the short names of a resource by its group and plural", () => {
      expect(getShortNames({ apiName: "deployments", group: "apps" })).toEqual(["deploy"]);
    });

    it("merges the short names of the versions of a resource", () => {
      expect(getShortNames({ apiName: "certificates", group: "cert-manager.io" })).toEqual(["cert", "certs"]);
    });

    it("returns none for an unknown resource", () => {
      expect(getShortNames({ apiName: "deployments", group: "extensions" })).toEqual([]);
    });

    it("returns none for a resource without short names", () => {
      expect(getShortNames({ apiName: "leases", group: "coordination.k8s.io" })).toEqual([]);
    });

    it("keeps the core group apart from a named group with the same plural", () => {
      expect(getShortNames({ apiName: "events", group: "" })).toEqual(["ev"]);
      expect(getShortNames({ apiName: "events", group: "events.k8s.io" })).toEqual([]);
    });
  });

  describe("getResourceAliases", () => {
    const noShortNames = () => [];

    it("has the plural and the plural with its group", () => {
      expect(getResourceAliases({ apiName: "deployments", group: "apps" }, noShortNames)).toEqual([
        "deployments",
        "deployments.apps",
      ]);
    });

    it("has only the plural for the core group", () => {
      expect(getResourceAliases({ apiName: "services", group: "" }, noShortNames)).toEqual(["services"]);
    });

    it("includes the short names", () => {
      expect(getResourceAliases({ apiName: "services", group: "" }, () => ["svc"])).toEqual(["services", "svc"]);
    });

    it("lowercases every alias", () => {
      expect(getResourceAliases({ apiName: "Widgets", group: "Example.COM" }, () => ["WG"])).toEqual([
        "widgets",
        "widgets.example.com",
        "wg",
      ]);
    });

    it("leaves out duplicates", () => {
      expect(getResourceAliases({ apiName: "pods", group: "" }, () => ["po", "PO", "pods"])).toEqual(["pods", "po"]);
    });
  });

  describe("matchesCommandOption", () => {
    const deployments = option("Workloads: Deployments", ["deployments", "deployments.apps", "deploy"]);
    const endpoints = option("Network: Endpoints", ["endpoints", "ep"]);
    const preferences = option("Preferences: Open");

    it("matches a part of the title, ignoring case", () => {
      expect(matches(deployments, "DEPLOYM")).toBe(true);
      expect(matches(deployments, "loads: dep")).toBe(true);
    });

    it("matches an alias by its start", () => {
      expect(matches(endpoints, "ep")).toBe(true);
      expect(matches(deployments, "deployments.a")).toBe(true);
    });

    it("does not match an alias in its middle", () => {
      expect(matches(option("Some Page", ["deployments"]), "ep")).toBe(false);
      expect(matches(option("Network: Ingresses", ["ingresses", "ingresses.networking.k8s.io"]), "networking")).toBe(
        false,
      );
    });

    it("matches a command without aliases only by its title", () => {
      expect(matches(preferences, "pref")).toBe(true);
      expect(matches(preferences, "svc")).toBe(false);
    });

    it("ignores surrounding whitespace and upper case of the typed text", () => {
      expect(matches(option("Some Page", ["ep"]), "  EP ")).toBe(true);
      expect(matches(deployments, "  DEPLOY  ")).toBe(true);
    });

    it("does not match the text 'object' for a title without it", () => {
      expect(matches(deployments, "object")).toBe(false);
    });
  });

  describe("withExactAliasMatchesFirst", () => {
    const deployments = option("Workloads: Deployments", ["deployments", "deploy"]);
    const endpoints = option("Network: Endpoints", ["endpoints", "ep"]);
    const endpointSlices = option("Network: Endpoint Slices", ["endpointslices", "ep"]);
    const preferences = option("Preferences: Open");
    const options = [deployments, preferences, endpoints, endpointSlices];

    it("moves an exact alias match to the front", () => {
      expect(withExactAliasMatchesFirst([deployments, preferences, endpoints], "ep")).toEqual([
        endpoints,
        deployments,
        preferences,
      ]);
    });

    it("keeps the order of several exact matches and of the rest", () => {
      expect(withExactAliasMatchesFirst(options, " EP ")).toEqual([
        endpoints,
        endpointSlices,
        deployments,
        preferences,
      ]);
    });

    it("keeps the order when no alias equals the text", () => {
      expect(withExactAliasMatchesFirst(options, "dep")).toEqual(options);
    });

    it("keeps the order for empty text", () => {
      expect(withExactAliasMatchesFirst(options, "")).toEqual(options);
    });
  });
});
