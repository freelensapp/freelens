/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import navigateToWorkloadsMapInjectable from "../../common/front-end-routing/routes/cluster/workloads/resource-map/navigate-to-workloads-map.injectable";
import {
  type ApplicationBuilder,
  getApplicationBuilder,
} from "../../renderer/components/test-utils/get-application-builder";
import currentPathInjectable from "../../renderer/routes/current-path.injectable";

import type { RenderResult } from "@testing-library/react";

describe("resource map of the workloads", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;

  beforeEach(async () => {
    builder = getApplicationBuilder().setEnvironmentToClusterFrame();
    rendered = await builder.render();
  });

  const allowPods = () => builder.allowKubeResource({ apiName: "pods", group: "" });

  it("has no sidebar item while the pods cannot be listed", () => {
    expect(rendered.queryByTestId("sidebar-item-workloads-map")).not.toBeInTheDocument();
  });

  it("opens from the sidebar item below the overview", () => {
    allowPods();
    builder.navigateWith(navigateToWorkloadsMapInjectable);

    expect(builder.applicationWindow.only.di.inject(currentPathInjectable).get()).toBe("/workloads-map");
    expect(rendered.getByTestId("page-for-workloads-map")).toBeInTheDocument();
    expect(
      rendered.getAllByTestId(/^tab-link-for-sidebar-item-/).map((tab) => [tab.textContent, tab.dataset.isActiveTest]),
    ).toEqual([
      ["Overview", "false"],
      ["Resource Map", "true"],
      ["Pods", "false"],
    ]);
  });
});
