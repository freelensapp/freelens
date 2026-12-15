/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  azureManagedPrometheusDocumentationUrl,
  azurePrometheusProviderKind,
  gmpFrontendDocumentationUrl,
} from "@freelensapp/prometheus";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import requestMetricsProvidersInjectable from "../../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import openLinkInBrowserInjectable from "../../../../common/utils/open-link-in-browser.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { ClusterPrometheusSetting } from "../prometheus-setting";

import type { Mock } from "vitest";

import type { DiRender } from "../../test-utils/renderFor";

describe("ClusterPrometheusSetting", () => {
  let render: DiRender;
  let openLinkInBrowser: Mock;

  const clusterWithProvider = (type?: string) =>
    new Cluster({
      contextName: "some-context-name",
      id: "some-cluster-id",
      kubeConfigPath: "/some/path",
      preferences: type ? { prometheusProvider: { type } } : {},
    });

  beforeEach(() => {
    const di = getDiForUnitTesting();

    openLinkInBrowser = vi.fn(async () => {});

    di.override(requestMetricsProvidersInjectable, () => async () => [
      { id: "operator", name: "Prometheus Operator", isConfigurable: true },
      { id: "gke", name: "Google Managed Prometheus", isConfigurable: true },
      { id: azurePrometheusProviderKind, name: "Azure Managed Prometheus", isConfigurable: true },
    ]);
    di.override(openLinkInBrowserInjectable, () => openLinkInBrowser);

    render = renderFor(di);
  });

  it("shows the hint for the GMP frontend and its link when the GKE provider is selected", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("gke")} />);
    const hint = await dom.findByTestId("cluster-prometheus-gke-hint");

    expect(hint.textContent).toContain("gke.gcr.io/prometheus-engine/frontend");
    expect(hint.textContent).toContain("gmp-public, gmp-system, monitoring, default");

    const link = dom.getByText("the Google Cloud documentation");

    expect(link.getAttribute("href")).toBe(gmpFrontendDocumentationUrl);
  });

  it("opens the link in the browser", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("gke")} />);
    const link = await dom.findByText("the Google Cloud documentation");

    await userEvent.setup().click(link);

    expect(openLinkInBrowser).toHaveBeenCalledWith(gmpFrontendDocumentationUrl);
  });

  it("shows the generic hint for another provider", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("operator")} />);

    expect(await dom.findByText(/tries to auto-detect address if left empty/)).toBeDefined();
    expect(dom.queryByTestId("cluster-prometheus-gke-hint")).toBeNull();
  });

  it("shows no hint for the GMP frontend with Auto Detect", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider()} />);

    expect(await dom.findByText("Auto Detect Prometheus")).toBeDefined();
    expect(dom.queryByTestId("cluster-prometheus-gke-hint")).toBeNull();
    expect(dom.queryByTestId("cluster-prometheus-azure-hint")).toBeNull();
  });

  it("shows the Azure Managed Prometheus fields, hint, and documentation link", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider(azurePrometheusProviderKind)} />);
    const hint = await dom.findByTestId("cluster-prometheus-azure-hint");

    expect(hint.textContent).toContain("az monitor account show");
    expect(hint.textContent).toContain("kubelogin");

    const link = dom.getByText("the Azure Monitor documentation");

    expect(link.getAttribute("href")).toBe(azureManagedPrometheusDocumentationUrl);
    await userEvent.setup().click(link);
    expect(openLinkInBrowser).toHaveBeenCalledWith(azureManagedPrometheusDocumentationUrl);
  });

  it("trims directUrl, saves clusterName, and strips stale bearerToken on Azure Managed Prometheus", async () => {
    const cluster = new Cluster({
      contextName: "some-context-name",
      id: "some-cluster-id",
      kubeConfigPath: "/some/path",
      preferences: {
        prometheusProvider: { type: azurePrometheusProviderKind },
        prometheus: {
          namespace: "",
          service: "",
          port: 0,
          prefix: "",
          bearerToken: "stale-openshift-token",
        },
      },
    });
    const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
    const user = userEvent.setup();

    const urlInput = await dom.findByPlaceholderText("https://<workspace>.<region>.prometheus.monitor.azure.com");
    const clusterInput = dom.getByPlaceholderText("my-aks-cluster");

    expect(clusterInput).toBeDisabled();

    await user.type(urlInput, "  https://amw-demo.westeurope.prometheus.monitor.azure.com  ");
    await user.tab();

    expect(clusterInput).not.toBeDisabled();

    await user.type(clusterInput, "aks-prod");
    await user.tab();

    expect(cluster.preferences.prometheus).toEqual({
      namespace: "",
      service: "",
      port: 0,
      prefix: "",
      https: false,
      directUrl: "https://amw-demo.westeurope.prometheus.monitor.azure.com",
      bearerToken: undefined,
      clusterName: "aks-prod",
    });
  });
});
