/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, screen } from "@testing-library/react";
import { computed, observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import navigateToCatalogInjectable from "../../../common/front-end-routing/routes/catalog/navigate-to-catalog.injectable";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import requestClusterActivationInjectable from "../../../features/cluster/activation/renderer/request-activation.injectable";
import getClusterByIdInjectable from "../../../features/cluster/storage/common/get-by-id.injectable";
import catalogEntityRegistryInjectable from "../../api/catalog/entity/registry.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import clusterFrameHandlerInjectable from "./cluster-frame-handler.injectable";
import { ClusterView } from "./cluster-view";
import clusterViewRouteParametersInjectable from "./cluster-view-route-parameters.injectable";

import type { CatalogEntity } from "../../../common/catalog";
import type { CatalogEntityRegistry } from "../../api/catalog/entity/registry";
import type { ClusterFrameHandler } from "./cluster-frame-handler";

vi.mock("../../../common/ipc", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ipcRendererOn: () => () => {},
}));

const clusterId = "some-cluster-id";

describe("ClusterView", () => {
  const catalog = observable.map<string, CatalogEntity>([], { deep: false });
  const clusters = observable.map<string, Cluster>([], { deep: false });
  const navigateToCatalog = vi.fn();
  const requestClusterActivation = vi.fn(async () => {});
  const initView = vi.fn();

  const setInCatalog = (isInCatalog: boolean) =>
    act(() =>
      runInAction(() => {
        if (isInCatalog) {
          catalog.set(clusterId, { getName: () => "some-cluster" } as CatalogEntity);
        } else {
          catalog.delete(clusterId);
        }
      }),
    );

  const renderView = () => {
    const di = getDiForUnitTesting();

    di.override(clusterViewRouteParametersInjectable, () => ({ clusterId: computed(() => clusterId) }));
    di.override(navigateToCatalogInjectable, () => navigateToCatalog);
    di.override(navigateToEntitySettingsInjectable, () => vi.fn());
    di.override(requestClusterActivationInjectable, () => requestClusterActivation);
    di.override(getClusterByIdInjectable, () => (id) => clusters.get(id));
    di.override(
      clusterFrameHandlerInjectable,
      () =>
        ({
          initView,
          setVisibleCluster: vi.fn(),
          clearVisibleCluster: vi.fn(),
          hasLoadedView: () => false,
        }) as unknown as ClusterFrameHandler,
    );
    di.override(
      catalogEntityRegistryInjectable,
      () => ({ getById: (id: string) => catalog.get(id) }) as unknown as CatalogEntityRegistry,
    );

    return renderFor(di)(<ClusterView />);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    runInAction(() => {
      catalog.clear();
      clusters.set(
        clusterId,
        new Cluster({ contextName: "some-context", id: clusterId, kubeConfigPath: "/some/path/to/kubeconfig" }),
      );
    });
  });

  it("goes to the catalog when it is opened for a cluster that is not there", () => {
    renderView();

    expect(navigateToCatalog).toHaveBeenCalledOnce();
    expect(requestClusterActivation).not.toHaveBeenCalled();
  });

  it("offers the way back to the catalog when the cluster on screen leaves it, and not before", () => {
    setInCatalog(true);
    renderView();

    expect(screen.getByText("Connecting…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back to Catalog" })).not.toBeInTheDocument();

    setInCatalog(false);

    expect(screen.queryByText("Connecting…")).not.toBeInTheDocument();
    expect(screen.getByText("This cluster is no longer in the catalog.")).toBeInTheDocument();
    expect(navigateToCatalog).not.toHaveBeenCalled();

    act(() => screen.getByRole("button", { name: "Back to Catalog" }).click());

    expect(navigateToCatalog).toHaveBeenCalledOnce();
  });

  it("connects the cluster on screen again when it comes back to the catalog", () => {
    setInCatalog(true);
    renderView();
    setInCatalog(false);

    expect(requestClusterActivation).toHaveBeenCalledOnce();
    expect(initView).toHaveBeenCalledOnce();

    setInCatalog(true);

    expect(screen.getByText("Connecting…")).toBeInTheDocument();
    expect(requestClusterActivation).toHaveBeenCalledTimes(2);
    expect(requestClusterActivation).toHaveBeenLastCalledWith({ clusterId });
    expect(initView).toHaveBeenCalledTimes(2);
  });

  it("goes to the catalog when the cluster on screen is removed", () => {
    setInCatalog(true);
    renderView();
    act(() => runInAction(() => clusters.delete(clusterId)));
    setInCatalog(false);

    expect(navigateToCatalog).toHaveBeenCalled();
    expect(requestClusterActivation).toHaveBeenCalledOnce();
  });

  it("does not connect again when only the data of the cluster in the catalog change", () => {
    setInCatalog(true);
    renderView();
    setInCatalog(true);

    expect(requestClusterActivation).toHaveBeenCalledOnce();
  });
});
