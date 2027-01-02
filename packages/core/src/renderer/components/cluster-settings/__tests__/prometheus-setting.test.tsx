/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { defaultPrometheusNamespaces, gmpFrontendDocumentationUrl } from "@freelensapp/prometheus";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { runInAction } from "mobx";
import selectEvent from "react-select-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import requestMetricsProvidersInjectable from "../../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import openLinkInBrowserInjectable from "../../../../common/utils/open-link-in-browser.injectable";
import requestExternalPrometheusSecretInjectable from "../../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";
import requestOpenShiftPrometheusTokenInjectable from "../../../../features/cluster/openshift-prometheus-token/renderer/request-openshift-prometheus-token.injectable";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { ClusterPrometheusSetting } from "../prometheus-setting";

import type { Mock } from "vitest";

import type { ClusterPrometheusPreferences } from "../../../../common/cluster-types";
import type { SecretResponse } from "../../../../features/address-bound-secrets/common/secret-status";
import type { UserPreferencesState } from "../../../../features/user-preferences/common/state.injectable";
import type { DiRender } from "../../test-utils/renderFor";

describe("ClusterPrometheusSetting", () => {
  let render: DiRender;
  let openLinkInBrowser: Mock;
  let requestExternalPrometheusSecret: Mock;
  let userPreferences: UserPreferencesState;
  let requestToken: Mock;
  let tokenResponse: SecretResponse;

  const clusterWithProvider = (type?: string, preferences: ClusterPrometheusPreferences = {}) =>
    new Cluster({
      contextName: "some-context-name",
      id: "some-cluster-id",
      kubeConfigPath: "/some/path",
      preferences: { ...(type ? { prometheusProvider: { type } } : {}), ...preferences },
    });

  beforeEach(() => {
    const di = getDiForUnitTesting();

    openLinkInBrowser = vi.fn(async () => {});

    di.override(requestMetricsProvidersInjectable, () => async () => [
      { id: "operator", name: "Prometheus Operator", isConfigurable: true },
      { id: "gke", name: "Google Managed Prometheus", isConfigurable: true },
      { id: "victoria-metrics-operator", name: "VictoriaMetrics Operator", isConfigurable: true },
      { id: "victoria-metrics-helm", name: "VictoriaMetrics Helm", isConfigurable: true },
      { id: "mimir", name: "Mimir", isConfigurable: true },
      { id: "openshift", name: "OpenShift", isConfigurable: true },
      { id: "lens", name: "Lens", isConfigurable: false },
    ]);
    di.override(openLinkInBrowserInjectable, () => openLinkInBrowser);

    requestExternalPrometheusSecret = vi.fn(async () => ({ status: "fulfilled", isAvailable: true, isStored: true }));
    di.override(requestExternalPrometheusSecretInjectable, () => requestExternalPrometheusSecret);
    tokenResponse = { status: "fulfilled", isAvailable: true, isStored: false };
    requestToken = vi.fn(async () => tokenResponse);
    di.override(requestOpenShiftPrometheusTokenInjectable, () => requestToken);

    userPreferences = di.inject(userPreferencesStateInjectable);
    runInAction(() => {
      userPreferences.autoDetectPrometheus = true;
    });

    render = renderFor(di);
  });

  it("shows the hint for the GMP frontend and its link when the GKE provider is selected", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("gke")} />);
    const hint = await dom.findByTestId("cluster-prometheus-gke-hint");

    expect(hint.textContent).toContain("the image prometheus-engine/frontend, from any registry");
    expect(hint.textContent).toContain("looks in the namespaces to search");
    expect(hint.textContent).not.toContain("in any namespace");
    expect(hint.textContent).toContain("detects the GKE cluster from the metrics of the node the frontend runs on");
    expect(hint.textContent).toContain("unless that service has the annotation freelens.app/gke-cluster-name");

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

  it.each([
    ["the address", "<namespace>/<service>:<port>", "monitoring/mim"],
    ["the prefix", "/prometheus", "/prom"],
    ["the tenant", "anonymous", "team"],
  ])("keeps %s as it is typed when the settings are synced", async (_, placeholder, text) => {
    const cluster = clusterWithProvider("mimir");
    const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

    fireEvent.change(await dom.findByPlaceholderText(placeholder), { target: { value: text } });

    // The same settings in new objects, as they come back from the main process.
    act(() => cluster.updateModel(cluster.toJSON()));

    expect(dom.queryByDisplayValue(text)).not.toBeNull();
  });

  it.each([
    ["victoria-metrics-operator", "managed by its operator"],
    ["victoria-metrics-helm", "installed with the chart victoria-metrics-single or victoria-metrics-cluster"],
  ])("says what the %s provider reads, and which path a vmselect needs", async (type, installation) => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider(type)} />);

    expect(await dom.findByText(new RegExp(`^VictoriaMetrics ${installation}`))).toBeDefined();
    expect(dom.getByText(/needs \/select\/<tenant>\/prometheus/)).toBeDefined();
  });

  it("says nothing about VictoriaMetrics for another provider", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("operator")} />);

    expect(await dom.findByText(/An optional path prefix/)).toBeDefined();
    expect(dom.queryByText(/vmselect|^VictoriaMetrics (managed|installed)/)).toBeNull();
  });

  describe("the external URL", () => {
    const address = { namespace: "mimir", service: "mimir-gateway", port: 80, prefix: "/prometheus" };
    const urlPlaceholder = "https://prometheus.example.com";
    const selectMode = async (dom: ReturnType<typeof render>, mode: string) => {
      const input = () => dom.container.querySelector<HTMLElement>("#cluster-prometheus-connection-mode-input");

      await waitFor(() => expect(input()).not.toBeNull());
      // The menu of the select is in a portal on document.body.
      await selectEvent.select(input()!, mode, { container: document.body });
    };

    it.each(["mimir", "operator"])(
      "is stored for the provider %s once it is typed, next to the address",
      async (type) => {
        const cluster = clusterWithProvider(type, { prometheus: address });
        const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

        await selectMode(dom, "External URL");
        expect(cluster.preferences.prometheus).toEqual(address);

        const url = await dom.findByPlaceholderText(urlPlaceholder);

        expect(dom.queryByPlaceholderText("<namespace>/<service>:<port>")).toBeNull();
        expect(dom.queryByTestId("cluster-prometheus-namespaces")).toBeNull();

        fireEvent.change(url, { target: { value: " https://mimir.example.com " } });
        fireEvent.blur(url);

        expect(cluster.preferences.prometheus).toMatchObject({ ...address, externalUrl: "https://mimir.example.com" });
        expect(dom.getByPlaceholderText(urlPlaceholder)).toBeDefined();
      },
    );

    it.each([
      ["an address", { prometheus: address }],
      ["no address", {}],
    ])("stays chosen while it is typed, with %s stored, when the settings are synced", async (_, preferences) => {
      const cluster = clusterWithProvider("mimir", preferences);
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      await selectMode(dom, "External URL");
      fireEvent.change(await dom.findByPlaceholderText(urlPlaceholder), { target: { value: "https://mimir.ex" } });

      // The same settings in new objects, as they come back from the main process.
      act(() => cluster.updateModel(cluster.toJSON()));

      expect(dom.queryByDisplayValue("https://mimir.ex")).not.toBeNull();
    });

    it("stays chosen when its field is left empty", async () => {
      const cluster = clusterWithProvider("mimir", { prometheus: address });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      await selectMode(dom, "External URL");
      fireEvent.blur(await dom.findByPlaceholderText(urlPlaceholder));

      expect(dom.queryByPlaceholderText(urlPlaceholder)).not.toBeNull();
      expect(cluster.preferences.prometheus).toMatchObject(address);
    });

    it("is not stored with a password in it", async () => {
      const cluster = clusterWithProvider("mimir", { prometheus: address });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      await selectMode(dom, "External URL");

      const url = await dom.findByPlaceholderText(urlPlaceholder);

      fireEvent.change(url, { target: { value: "https://reader:s3cret@mimir.example.com" } });
      fireEvent.blur(url);

      expect((await dom.findByRole("alert")).textContent).toContain("must not contain a user name or a password");
      expect(cluster.preferences.prometheus).toEqual(address);
    });

    it("holds the whole path, so the prefix of the service is hidden but stays stored", async () => {
      const cluster = clusterWithProvider("mimir", { prometheus: address });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      expect(await dom.findByText("Custom path prefix")).toBeDefined();

      await selectMode(dom, "External URL");

      const url = await dom.findByPlaceholderText(urlPlaceholder);

      expect(dom.queryByText("Custom path prefix")).toBeNull();
      expect(dom.getByText(/The URL of Mimir ends with \/prometheus/)).toBeDefined();

      fireEvent.change(url, { target: { value: "https://mimir.example.com/prometheus" } });
      fireEvent.blur(url);

      expect(cluster.preferences.prometheus?.prefix).toBe("/prometheus");
    });

    it("keeps its authentication when the URL is saved again", async () => {
      const cluster = clusterWithProvider("mimir", {
        prometheus: { ...address, externalUrl: "https://mimir.example.com", externalAuth: { type: "bearer" } },
      });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const url = await dom.findByDisplayValue("https://mimir.example.com");

      fireEvent.change(url, { target: { value: "https://mimir.example.com/prometheus" } });
      fireEvent.blur(url);

      expect(cluster.preferences.prometheus).toMatchObject({
        externalUrl: "https://mimir.example.com/prometheus",
        externalAuth: { type: "bearer" },
      });
      expect(requestExternalPrometheusSecret).not.toHaveBeenCalledWith(
        expect.objectContaining({ operation: "delete" }),
      );
    });

    it("is removed with its secret, and the address used again, on the way back to the service", async () => {
      const cluster = clusterWithProvider("mimir", {
        prometheus: { ...address, externalUrl: "https://mimir.example.com", externalAuth: { type: "bearer" } },
      });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      await dom.findByDisplayValue("https://mimir.example.com");
      await selectMode(dom, "In-cluster service");

      expect(await dom.findByDisplayValue("mimir/mimir-gateway:80")).toBeDefined();
      expect(cluster.preferences.prometheus?.externalUrl).toBeUndefined();
      expect(cluster.preferences.prometheus?.externalAuth).toBeUndefined();
      expect(requestExternalPrometheusSecret).toHaveBeenCalledWith({ operation: "delete", clusterId: cluster.id });
      expect(cluster.preferences.prometheus).toMatchObject(address);
    });

    it("leaves the direct URL of OpenShift and its token stored when it is removed", async () => {
      const directUrl = "https://prometheus.example.com";
      const cluster = clusterWithProvider("mimir", {
        prometheus: { ...address, directUrl, externalUrl: "https://mimir.example.com" },
      });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      await dom.findByDisplayValue("https://mimir.example.com");
      await selectMode(dom, "In-cluster service");

      expect(cluster.preferences.prometheus).toMatchObject({ ...address, directUrl, externalUrl: undefined });
      expect(requestToken).not.toHaveBeenCalled();
    });

    it("is not offered for OpenShift, which keeps the stored one", async () => {
      const cluster = clusterWithProvider("openshift", {
        prometheus: { ...address, externalUrl: "https://mimir.example.com" },
      });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const prefix = await dom.findByPlaceholderText("/prometheus");

      expect(dom.queryByText("Connection mode")).toBeNull();

      fireEvent.change(prefix, { target: { value: "/other" } });
      fireEvent.blur(prefix);

      expect(cluster.preferences.prometheus).toMatchObject({
        prefix: "/other",
        externalUrl: "https://mimir.example.com",
      });
    });
  });

  describe("the label filter of Mimir", () => {
    const namePlaceholder = "Cluster label name (e.g. cluster)";
    const valuePlaceholder = "Cluster label value";

    it("is stored once both of its fields are filled", async () => {
      const cluster = clusterWithProvider("mimir");
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const name = await dom.findByPlaceholderText(namePlaceholder);
      const value = dom.getByPlaceholderText(valuePlaceholder);

      fireEvent.change(name, { target: { value: "cluster_name" } });
      fireEvent.blur(name);
      expect(cluster.preferences.mimirClusterFilter).toBeUndefined();

      fireEvent.change(value, { target: { value: "prod" } });
      fireEvent.blur(value);
      expect(cluster.preferences.mimirClusterFilter).toEqual({ label: "cluster_name", value: "prod" });
    });

    it("is removed when one field is cleared, and the other field stays", async () => {
      const cluster = clusterWithProvider("mimir", { mimirClusterFilter: { label: "cluster_name", value: "prod" } });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const value = await dom.findByDisplayValue("prod");

      fireEvent.change(value, { target: { value: "" } });
      fireEvent.blur(value);

      expect(cluster.preferences.mimirClusterFilter).toBeUndefined();
      expect(dom.getByDisplayValue("cluster_name")).toBeDefined();
    });
  });

  describe("the tenant of Mimir", () => {
    const tenantInput = "cluster-prometheus-mimir-tenant";

    it("is stored without the spaces around it, and apart from the address", async () => {
      const cluster = clusterWithProvider("mimir");
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const input = await dom.findByTestId(tenantInput);

      fireEvent.change(input, { target: { value: " team-a " } });
      fireEvent.blur(input);

      expect(cluster.preferences.mimirTenant).toBe("team-a");
      expect(cluster.preferences.prometheus).toBeUndefined();
    });

    it("is removed when the field is cleared", async () => {
      const cluster = clusterWithProvider("mimir", { mimirTenant: "team-a" });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const input = (await dom.findByTestId(tenantInput)) as HTMLInputElement;

      expect(input.value).toBe("team-a");

      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);

      expect(cluster.preferences.mimirTenant).toBeUndefined();
    });

    it("is not shown for another provider", async () => {
      const dom = render(
        <ClusterPrometheusSetting cluster={clusterWithProvider("operator", { mimirTenant: "team-a" })} />,
      );

      expect(await dom.findByText(/An optional path prefix/)).toBeDefined();
      expect(dom.queryByTestId(tenantInput)).toBeNull();
    });
  });

  describe("the bearer token of OpenShift", () => {
    const clusterId = "some-cluster-id";
    const directUrl = "https://prometheus.example.com";
    const urlPlaceholder = "https://prometheus-k8s-openshift-monitoring.apps.example.com";
    const tokenInput = "cluster-prometheus-bearer-token";
    const settings = { namespace: "", service: "", port: 0, prefix: "", directUrl };

    const type = (input: HTMLElement, value: string) => {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };

    it("goes to main when it is typed, and not to the settings", async () => {
      const cluster = clusterWithProvider("openshift", { prometheus: settings });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const input = (await dom.findByTestId(tokenInput)) as HTMLInputElement;

      expect(input.type).toBe("password");
      tokenResponse = { status: "fulfilled", isAvailable: true, isStored: true };
      type(input, " some-token ");

      await waitFor(() => expect(input.placeholder).toContain("The token is stored"));
      expect(input.value).toBe("");
      expect(requestToken).toHaveBeenCalledWith({ operation: "set", clusterId, directUrl, token: "some-token" });
      expect(JSON.stringify(cluster.preferences)).not.toContain("some-token");
    });

    it("takes none before the URL is set", async () => {
      const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("openshift")} />);

      expect(((await dom.findByTestId(tokenInput)) as HTMLInputElement).disabled).toBe(true);
    });

    it("says that the system has no secret store before the URL is set too", async () => {
      tokenResponse = { status: "fulfilled", isAvailable: false, isStored: false };

      const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider("openshift")} />);

      expect(await dom.findByText(/This system has no secret store/)).toBeDefined();
    });

    it("is removed on request, from the settings too", async () => {
      const cluster = clusterWithProvider("openshift", { prometheus: { ...settings, bearerToken: "some-token" } });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      fireEvent.click(await dom.findByTestId(`${tokenInput}-remove`));

      expect(requestToken).toHaveBeenCalledWith({ operation: "delete", clusterId });
      expect(cluster.preferences.prometheus).toMatchObject({ directUrl, bearerToken: undefined });
    });

    it("is removed when the URL is cleared", async () => {
      const cluster = clusterWithProvider("openshift", { prometheus: settings });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      type(await dom.findByPlaceholderText(urlPlaceholder), "");

      expect(requestToken).toHaveBeenCalledWith({ operation: "delete", clusterId });
      expect(cluster.preferences.prometheus).toBeUndefined();
    });

    it("stays stored, with its URL, when the settings of another provider are saved", async () => {
      const cluster = clusterWithProvider("operator", { prometheus: settings });
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

      type(await dom.findByPlaceholderText("/prometheus"), "/other");

      expect(cluster.preferences.prometheus).toMatchObject({ directUrl, prefix: "/other" });
      expect(requestToken).not.toHaveBeenCalledWith(expect.objectContaining({ operation: "delete" }));
    });

    describe("when it is not encrypted, as the system has no secret store", () => {
      let cluster: Cluster;

      beforeEach(() => {
        tokenResponse = { status: "fulfilled", isAvailable: false, isStored: false };
        cluster = clusterWithProvider("openshift", { prometheus: { ...settings, bearerToken: "some-token" } });
      });

      it("says so, does not show it, and takes no new one", async () => {
        const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

        expect(await dom.findByTestId(`${tokenInput}-not-encrypted`)).toBeDefined();
        expect(await dom.findByText(/This system has no secret store/)).toBeDefined();

        const input = dom.getByTestId(tokenInput) as HTMLInputElement;

        expect(input.disabled).toBe(true);
        expect(input.value).toBe("");
        expect(dom.container.innerHTML).not.toContain("some-token");
      });

      it.each([
        ["stays with another path of the same host", `${directUrl}/path`, "some-token"],
        ["is removed with a URL of another host", "https://other.example.com", undefined],
      ])("%s", async (_, url, expected) => {
        const dom = render(<ClusterPrometheusSetting cluster={cluster} />);

        type(await dom.findByPlaceholderText(urlPlaceholder), url);

        expect(cluster.preferences.prometheus).toMatchObject({ directUrl: url, bearerToken: expected });
      });
    });
  });

  it("shows no hint for the GMP frontend with Auto Detect", async () => {
    const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider()} />);

    expect(await dom.findByText("Auto Detect Prometheus")).toBeDefined();
    expect(dom.queryByTestId("cluster-prometheus-gke-hint")).toBeNull();
  });

  describe("the namespaces to search", () => {
    const address = { namespace: "some-team", service: "my-prometheus", port: 9090, prefix: "" };

    const renderList = async (cluster: Cluster) => {
      const dom = render(<ClusterPrometheusSetting cluster={cluster} />);
      const section = await dom.findByTestId("cluster-prometheus-namespaces");

      const items = () => Array.from(section.querySelectorAll(".el-value"), ({ textContent }) => textContent);
      const remove = (namespace: string) => {
        const item = within(section).getByText(namespace, { selector: ".el-value" }).closest<HTMLElement>(".el-item")!;

        fireEvent.click(item.querySelector(".el-value-remove .Icon")!);
      };
      const add = async (text: string) => {
        await userEvent.setup().type(within(section).getByRole("textbox"), `${text}{Enter}`);
      };

      return { dom, items, remove, add };
    };

    const isStored = (cluster: Cluster) =>
      Object.hasOwn(JSON.parse(JSON.stringify(cluster.toJSON())).preferences, "prometheusNamespaces");

    it.each([undefined, "operator", "gke", "lens"])("shows the default list with the provider %s", async (type) => {
      const cluster = clusterWithProvider(type);
      const { items } = await renderList(cluster);

      expect(items()).toEqual(defaultPrometheusNamespaces);
      expect(isStored(cluster)).toBe(false);
    });

    it("shows the changed list", async () => {
      const { items } = await renderList(clusterWithProvider(undefined, { prometheusNamespaces: ["some-team"] }));

      expect(items()).toEqual(["some-team"]);
    });

    it("is hidden when the address of the service is set", async () => {
      const dom = render(
        <ClusterPrometheusSetting cluster={clusterWithProvider("operator", { prometheus: address })} />,
      );

      expect(await dom.findByDisplayValue("some-team/my-prometheus:9090")).toBeDefined();
      expect(dom.queryByTestId("cluster-prometheus-namespaces")).toBeNull();
    });

    it("is hidden once the user sets the address, and shown again once it is cleared", async () => {
      const { dom } = await renderList(clusterWithProvider("operator"));
      const input = dom.getByPlaceholderText("<namespace>/<service>:<port>");

      fireEvent.change(input, { target: { value: "some-team/my-prometheus:9090" } });
      fireEvent.blur(input);
      expect(dom.queryByTestId("cluster-prometheus-namespaces")).toBeNull();

      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(dom.getByTestId("cluster-prometheus-namespaces")).toBeDefined();
    });

    it("stores the whole list once a namespace is added", async () => {
      const cluster = clusterWithProvider();
      const { items, add } = await renderList(cluster);

      await add("team-a,team-b");

      expect(cluster.toJSON().preferences?.prometheusNamespaces).toEqual([
        ...defaultPrometheusNamespaces,
        "team-a",
        "team-b",
      ]);
      expect(items()).toEqual([...defaultPrometheusNamespaces, "team-a", "team-b"]);
    });

    it("does not add a namespace that is in the list already", async () => {
      const cluster = clusterWithProvider();
      const { add } = await renderList(cluster);

      await add("monitoring");

      expect(isStored(cluster)).toBe(false);
    });

    it("stores nothing once the list is the default one again", async () => {
      const cluster = clusterWithProvider();
      const { add, remove } = await renderList(cluster);

      await add("some-team");
      expect(isStored(cluster)).toBe(true);

      remove("some-team");
      expect(isStored(cluster)).toBe(false);
    });

    it("stores the list without a removed namespace", async () => {
      const cluster = clusterWithProvider();
      const { items, remove } = await renderList(cluster);

      remove("monitoring");

      expect(items()).not.toContain("monitoring");
      expect(cluster.toJSON().preferences?.prometheusNamespaces).toEqual(
        defaultPrometheusNamespaces.filter((namespace) => namespace !== "monitoring"),
      );
    });

    it("returns to the default list when the last namespace is removed", async () => {
      const cluster = clusterWithProvider(undefined, { prometheusNamespaces: ["some-team"] });
      const { items, remove } = await renderList(cluster);

      remove("some-team");

      expect(items()).toEqual(defaultPrometheusNamespaces);
      expect(isStored(cluster)).toBe(false);
    });

    describe("with auto-detection turned off in the preferences", () => {
      beforeEach(() => {
        runInAction(() => {
          userPreferences.autoDetectPrometheus = false;
        });
      });

      it("says so and hides the list with Auto Detect", async () => {
        const dom = render(<ClusterPrometheusSetting cluster={clusterWithProvider()} />);

        expect((await dom.findByTestId("cluster-prometheus-auto-detect-off")).textContent).toContain(
          "turned off in the preferences",
        );
        expect(dom.queryByTestId("cluster-prometheus-namespaces")).toBeNull();
      });

      it("shows the list with a chosen provider", async () => {
        const { dom, items } = await renderList(clusterWithProvider("operator"));

        expect(items()).toEqual(defaultPrometheusNamespaces);
        expect(dom.queryByTestId("cluster-prometheus-auto-detect-off")).toBeNull();
      });
    });
  });
});
