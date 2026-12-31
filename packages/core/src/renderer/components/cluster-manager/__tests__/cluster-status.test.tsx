/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import navigateToCatalogInjectable from "../../../../common/front-end-routing/routes/catalog/navigate-to-catalog.injectable";
import navigateToEntitySettingsInjectable from "../../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import requestClusterActivationInjectable from "../../../../features/cluster/activation/renderer/request-activation.injectable";
import catalogEntityRegistryInjectable from "../../../api/catalog/entity/registry.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import ipcRendererInjectable from "../../../utils/channel/ipc-renderer.injectable";
import { type DiRender, renderFor } from "../../test-utils/renderFor";
import { ClusterStatus } from "../cluster-status";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type { Cluster } from "../../../../common/cluster/cluster";

const cluster = {
  id: "cluster-1",
  name: { get: () => "test-cluster" },
} as unknown as Cluster;

describe("cluster-status", () => {
  let di: DiContainer;
  let render: DiRender;
  let navigateToCatalogMock: Mock;

  beforeEach(() => {
    di = getDiForUnitTesting();

    navigateToCatalogMock = vi.fn();

    di.override(navigateToCatalogInjectable, () => navigateToCatalogMock);
    di.override(navigateToEntitySettingsInjectable, () => vi.fn());
    di.override(requestClusterActivationInjectable, () => vi.fn());
    di.override(catalogEntityRegistryInjectable, () => ({ getById: () => undefined }) as never);
    di.override(ipcRendererInjectable, () => ({ invoke: () => {}, on: () => {}, off: () => {} }) as never);

    render = renderFor(di);
  });

  it("shows a way back to the cluster list while connecting", () => {
    render(<ClusterStatus cluster={cluster} />);

    expect(screen.getByText("Connecting…")).toBeInTheDocument();
    expect(screen.getByText("Back to cluster list")).toBeInTheDocument();
  });

  it("navigates to the catalog when the back link is clicked", () => {
    render(<ClusterStatus cluster={cluster} />);

    fireEvent.click(screen.getByText("Back to cluster list"));

    expect(navigateToCatalogMock).toHaveBeenCalled();
  });
});
