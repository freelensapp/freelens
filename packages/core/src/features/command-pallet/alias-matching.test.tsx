/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import userEvent from "@testing-library/user-event";
import { computed, runInAction } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import platformInjectable from "../../common/vars/platform.injectable";
import activeEntityInjectable from "../../renderer/api/catalog/entity/active.injectable";
import activeKubernetesClusterInjectable from "../../renderer/cluster-frame-context/active-kubernetes-cluster.injectable";
import hostedClusterInjectable from "../../renderer/cluster-frame-context/hosted-cluster.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

import type { RenderResult } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

import type { KubeApiResource } from "../../common/rbac";

const discovered = (apiName: string, group: string, shortNames: string[]): KubeApiResource => ({
  apiName,
  group,
  kind: "SomeKind",
  version: "v1",
  namespaced: true,
  shortNames,
});

describe("Command Pallet: finding a page by the names of its resource", () => {
  let rendered: RenderResult;
  let user: UserEvent;

  const shownCommands = () =>
    [...rendered.baseElement.querySelectorAll(".command-palette-search-input-options .Select__option")].map(
      (option) => option.textContent,
    );

  beforeEach(async () => {
    const builder = getApplicationBuilder();

    user = userEvent.setup({ delay: null });
    builder.setEnvironmentToClusterFrame();
    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.override(platformInjectable, () => "linux");
      windowDi.override(activeEntityInjectable, () =>
        computed(() => windowDi.inject(activeKubernetesClusterInjectable).get() ?? undefined),
      );
    });

    rendered = await builder.render();

    builder.allowKubeResource({ apiName: "deployments", group: "apps" });
    builder.allowKubeResource({ apiName: "endpoints", group: "" });
    builder.allowKubeResource({ apiName: "services", group: "" });

    runInAction(() => {
      builder.applicationWindow.only.di
        .inject(hostedClusterInjectable)
        ?.knownResources.replace([
          discovered("deployments", "apps", ["deploy"]),
          discovered("endpoints", "", ["ep"]),
          discovered("services", "", ["svc"]),
        ]);
    });

    await user.keyboard("{Shift>}{Control>}P{/Control}{/Shift}");
  });

  it("lists the page of a resource for one of its short names", async () => {
    await user.keyboard("svc");

    expect(shownCommands()).toEqual(["Network: Services"]);
  });

  it("lists the page of a resource for its plural with its group", async () => {
    await user.keyboard("deployments.apps");

    expect(shownCommands()).toEqual(["Workloads: Deployments"]);
  });

  it("lists a page whose title contains the text", async () => {
    await user.keyboard("network: serv");

    expect(shownCommands()).toEqual(["Network: Services"]);
  });

  it("lists the pages in their own order when no alias equals the text", async () => {
    await user.keyboard("e");

    const commands = shownCommands();

    expect(commands.indexOf("Workloads: Deployments")).toBeLessThan(commands.indexOf("Network: Endpoints"));
  });

  it("lists the page with an alias equal to the text first, above an earlier page whose title contains it", async () => {
    await user.keyboard("ep");

    const commands = shownCommands();

    expect(commands[0]).toBe("Network: Endpoints");
    expect(commands).toContain("Workloads: Deployments");
  });
});
