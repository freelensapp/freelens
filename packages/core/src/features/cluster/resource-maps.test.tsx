/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import navigateToNetworkMapInjectable from "../../common/front-end-routing/routes/cluster/network/resource-map/navigate-to-network-map.injectable";
import navigateToStorageMapInjectable from "../../common/front-end-routing/routes/cluster/storage/resource-map/navigate-to-storage-map.injectable";
import navigateToAccessControlMapInjectable from "../../common/front-end-routing/routes/cluster/user-management/resource-map/navigate-to-access-control-map.injectable";
import {
  type ApplicationBuilder,
  getApplicationBuilder,
} from "../../renderer/components/test-utils/get-application-builder";
import currentPathInjectable from "../../renderer/routes/current-path.injectable";

import type { RenderResult } from "@testing-library/react";

const maps = [
  {
    section: "network",
    apiName: "services",
    navigate: navigateToNetworkMapInjectable,
    tabs: ["Resource Map", "Services", "Port Forwarding"],
  },
  {
    section: "storage",
    apiName: "persistentvolumeclaims",
    navigate: navigateToStorageMapInjectable,
    tabs: ["Resource Map", "Persistent Volume Claims"],
  },
  {
    section: "access-control",
    apiName: "serviceaccounts",
    navigate: navigateToAccessControlMapInjectable,
    tabs: ["Resource Map", "Service Accounts"],
  },
];

describe.each(maps)("resource map of the $section section", ({ section, apiName, navigate, tabs }) => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;

  beforeEach(async () => {
    builder = getApplicationBuilder().setEnvironmentToClusterFrame();
    rendered = await builder.render();
  });

  it(`has no sidebar item while the ${apiName} cannot be listed`, () => {
    expect(rendered.queryByTestId(`sidebar-item-${section}-map`)).not.toBeInTheDocument();
  });

  it("opens from the first sidebar item of the section", () => {
    builder.allowKubeResource({ apiName, group: "" });
    builder.navigateWith(navigate);

    expect(builder.applicationWindow.only.di.inject(currentPathInjectable).get()).toBe(`/${section}-map`);
    expect(rendered.getByTestId(`page-for-${section}-map`)).toBeInTheDocument();
    expect(rendered.getAllByTestId(/^tab-link-for-sidebar-item-/).map((tab) => tab.textContent)).toEqual(tabs);
    expect(rendered.getByTestId(`tab-link-for-sidebar-item-${section}-map`).dataset.isActiveTest).toBe("true");
  });
});
