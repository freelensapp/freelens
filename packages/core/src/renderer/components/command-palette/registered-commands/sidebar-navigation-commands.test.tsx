/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { noop } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { computed, runInAction } from "mobx";
import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getApplicationBuilder } from "../../test-utils/get-application-builder";
import sidebarNavigationCommandsInjectable from "./sidebar-navigation-commands.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { Cluster } from "../../../../common/cluster/cluster";
import type { KubeApiResource } from "../../../../common/rbac";
import type { CommandContext } from "./commands";

const clusterContext = { entity: { kind: "KubernetesCluster" } } as CommandContext;
const nonClusterContext = { entity: { kind: "SomethingElse" } } as CommandContext;

const testGroupSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-group",
  instantiate: () => ({
    parentId: null,
    title: "Test Group",
    onClick: noop,
    orderNumber: 1000,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const visibleLeafSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-visible-leaf",
  instantiate: () => ({
    parentId: testGroupSidebarItemInjectable.id,
    title: "Visible Leaf",
    onClick: noop,
    isVisible: computed(() => true),
    orderNumber: 1,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const hiddenLeafSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-hidden-leaf",
  instantiate: () => ({
    parentId: testGroupSidebarItemInjectable.id,
    title: "Hidden Leaf",
    onClick: noop,
    isVisible: computed(() => false),
    orderNumber: 2,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const nonStringTitleSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-non-string-title",
  instantiate: () => ({
    parentId: null,
    title: React.createElement("span", null, "Not a string"),
    onClick: noop,
    orderNumber: 1001,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const zeroWidthTitleSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-zero-width",
  instantiate: () => ({
    parentId: null,
    title: "source\u200b.toolkit\u200b.fluxcd\u200b.io",
    onClick: noop,
    orderNumber: 1002,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const resourceLeafSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-resource-leaf",
  instantiate: () => ({
    parentId: testGroupSidebarItemInjectable.id,
    title: "Widgets",
    onClick: noop,
    resource: { apiName: "widgets", group: "example.com" },
    orderNumber: 3,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const coreResourceLeafSidebarItemInjectable = getInjectable({
  id: "sidebar-item-test-core-resource-leaf",
  instantiate: () => ({
    parentId: testGroupSidebarItemInjectable.id,
    title: "Gadgets",
    onClick: noop,
    resource: { apiName: "gadgets", group: "" },
    orderNumber: 4,
  }),
  injectionToken: sidebarItemInjectionToken,
});

const discoveredResource = (resource: Pick<KubeApiResource, "apiName" | "group" | "version" | "shortNames">) => ({
  kind: "SomeKind",
  namespaced: true,
  ...resource,
});

describe("command-palette - navigation commands derived from the sidebar", () => {
  let windowDi: DiContainer;

  beforeEach(async () => {
    const builder = getApplicationBuilder();

    builder.setEnvironmentToClusterFrame();

    builder.beforeWindowStart(({ windowDi: di }) => {
      runInAction(() => {
        di.register(testGroupSidebarItemInjectable);
        di.register(visibleLeafSidebarItemInjectable);
        di.register(hiddenLeafSidebarItemInjectable);
        di.register(nonStringTitleSidebarItemInjectable);
        di.register(zeroWidthTitleSidebarItemInjectable);
        di.register(resourceLeafSidebarItemInjectable);
        di.register(coreResourceLeafSidebarItemInjectable);
      });
    });

    await builder.render();

    windowDi = builder.applicationWindow.only.di;
  });

  const getCommands = () => windowDi.inject(sidebarNavigationCommandsInjectable).get();
  const getAliases = (id: string) => getCommands().find((c) => c.id === `navigation.${id}`)?.aliases;
  const getHostedCluster = () => windowDi.inject(hostedClusterInjectable) as Cluster;

  it("emits a command for a navigable leaf item with a breadcrumb title", () => {
    const command = getCommands().find((c) => c.id === "navigation.sidebar-item-test-visible-leaf");

    expect(command?.title).toBe("Test Group: Visible Leaf");
  });

  it("does not emit a command for a grouping node with children", () => {
    const command = getCommands().find((c) => c.id === "navigation.sidebar-item-test-group");

    expect(command).toBeUndefined();
  });

  it("skips items whose title is not a plain string", () => {
    const command = getCommands().find((c) => c.id === "navigation.sidebar-item-test-non-string-title");

    expect(command).toBeUndefined();
  });

  it("strips zero-width spaces from titles", () => {
    const command = getCommands().find((c) => c.id === "navigation.sidebar-item-test-zero-width");

    expect(command?.title).toBe("source.toolkit.fluxcd.io");
  });

  it("is active only within an active cluster when the sidebar item is visible", () => {
    const command = getCommands().find((c) => c.id === "navigation.sidebar-item-test-visible-leaf");

    expect(command?.isActive?.(clusterContext)).toBe(true);
    expect(command?.isActive?.(nonClusterContext)).toBe(false);
  });

  it("is not active when the sidebar item is not visible", () => {
    const command = getCommands().find((c) => c.id === "navigation.sidebar-item-test-hidden-leaf");

    expect(command?.isActive?.(clusterContext)).toBe(false);
  });

  describe("when the hosted cluster discovers short names", () => {
    beforeEach(() => {
      runInAction(() => {
        getHostedCluster().knownResources.replace([
          discoveredResource({ apiName: "widgets", group: "example.com", version: "v1", shortNames: ["wd"] }),
          discoveredResource({ apiName: "widgets", group: "example.com", version: "v1beta1", shortNames: ["wdg"] }),
          discoveredResource({ apiName: "widgets", group: "other.example.com", version: "v1", shortNames: ["owd"] }),
          discoveredResource({ apiName: "gadgets", group: "", version: "v1", shortNames: ["gd"] }),
        ]);
      });
    });

    it("gives a leaf with a resource its plural, plural with group and short names", () => {
      expect(getAliases(resourceLeafSidebarItemInjectable.id)).toEqual(["widgets", "widgets.example.com", "wd", "wdg"]);
    });

    it("gives a leaf with a resource in the core group its plural and short names", () => {
      expect(getAliases(coreResourceLeafSidebarItemInjectable.id)).toEqual(["gadgets", "gd"]);
    });

    it("gives a leaf without a resource no aliases", () => {
      expect(getAliases(visibleLeafSidebarItemInjectable.id)).toEqual([]);
    });

    it("updates the aliases when the discovered resources change", () => {
      runInAction(() => {
        getHostedCluster().knownResources.replace([
          discoveredResource({ apiName: "widgets", group: "example.com", version: "v1", shortNames: ["wx"] }),
        ]);
      });

      expect(getAliases(resourceLeafSidebarItemInjectable.id)).toEqual(["widgets", "widgets.example.com", "wx"]);
    });
  });
});

describe("command-palette - navigation commands derived from the sidebar in the root frame", () => {
  let windowDi: DiContainer;

  beforeEach(async () => {
    const builder = getApplicationBuilder();

    builder.beforeWindowStart(({ windowDi: di }) => {
      runInAction(() => {
        di.register(testGroupSidebarItemInjectable);
        di.register(resourceLeafSidebarItemInjectable);
      });
    });

    await builder.render();

    windowDi = builder.applicationWindow.only.di;
  });

  it("has no hosted cluster", () => {
    expect(windowDi.inject(hostedClusterInjectable)).toBeUndefined();
  });

  it("gives a leaf with a resource its plural and plural with group, without short names", () => {
    const command = windowDi
      .inject(sidebarNavigationCommandsInjectable)
      .get()
      .find((c) => c.id === `navigation.${resourceLeafSidebarItemInjectable.id}`);

    expect(command?.aliases).toEqual(["widgets", "widgets.example.com"]);
  });
});
