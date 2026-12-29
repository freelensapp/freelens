/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  gkeClusterNameAnnotation,
  gkePrometheusProviderKind,
  gmpFrontendAppLabels,
  gmpFrontendDocumentationUrl,
  gmpFrontendImage,
  gmpFrontendNamespaces,
  gmpFrontendServiceNames,
} from "@freelensapp/prometheus";
import { Spinner } from "@freelensapp/spinner";
import { withInjectables } from "@ogre-tools/injectable-react";
import { autorun, computed, observable, reaction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { initialFilesystemMountpoints } from "../../../common/cluster-types";
import requestMetricsProvidersInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import openLinkInBrowserInjectable from "../../../common/utils/open-link-in-browser.injectable";
import productNameInjectable from "../../../common/vars/product-name.injectable";
import { Checkbox } from "../checkbox";
import { Input } from "../input";
import { SubTitle } from "../layout/sub-title";
import { Select } from "../select";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPrometheusPreferences } from "../../../common/cluster-types";
import type {
  MetricProviderInfo,
  RequestMetricsProviders,
} from "../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import type { OpenLinkInBrowser } from "../../../common/utils/open-link-in-browser.injectable";
import type { SelectOption } from "../select";

type PrometheusConfig = NonNullable<ClusterPrometheusPreferences["prometheus"]>;
type PrometheusRequestMethod = NonNullable<ClusterPrometheusPreferences["prometheusRequestMethod"]>;

function buildPrometheusConfig(
  parsed: string[],
  prefix: string,
  https: boolean,
  directUrl?: string,
  bearerToken?: string,
  customHeaders?: Record<string, string>,
): PrometheusConfig {
  const headers = customHeaders && Object.keys(customHeaders).length > 0 ? customHeaders : undefined;

  return {
    namespace: parsed[0] || "",
    service: parsed[1] || "",
    port: parseInt(parsed[2]) || 0,
    prefix,
    https,
    directUrl: directUrl || undefined,
    bearerToken: bearerToken || undefined,
    customHeaders: headers,
  };
}

export interface ClusterPrometheusSettingProps {
  cluster: Cluster;
}

const autoDetectPrometheus = Symbol("auto-detect-prometheus");

type ProviderValue = typeof autoDetectPrometheus | string;

interface Dependencies {
  productName: string;
  requestMetricsProviders: RequestMetricsProviders;
  openLinkInBrowser: OpenLinkInBrowser;
}

const requestMethodOptions: SelectOption<PrometheusRequestMethod>[] = [
  {
    value: "POST",
    label: "POST",
    isSelected: true,
  },
  {
    value: "GET",
    label: "GET",
    isSelected: false,
  },
];

@observer
class NonInjectedClusterPrometheusSetting extends React.Component<ClusterPrometheusSettingProps & Dependencies> {
  private readonly disposers: (() => void)[] = [];
  private nextHeaderId = 1;
  private updatingMimirFilter = false;

  @observable accessor mountpoints = "";
  @observable accessor path = ""; // <namespace>/<service>:<port>
  @observable accessor customPrefix = ""; // e.g. "/prometheus"
  @observable accessor useHttps = false; // whether to use https scheme for service proxy
  @observable accessor directUrl = ""; // direct URL to Prometheus (bypasses K8s service proxy)
  @observable accessor bearerToken = ""; // bearer token for Prometheus authentication
  @observable accessor anonymousTenant = false; // Mimir: send X-Scope-OrgID: anonymous
  @observable accessor customHeaders = observable.array<{ id: number; key: string; value: string }>();
  @observable accessor mimirFilterLabel = "";
  @observable accessor mimirFilterValue = "";
  @observable accessor connectionMode: "direct" | "service" = "service"; // Mimir: K8s service (default) or direct URL
  @observable accessor requestMethod: PrometheusRequestMethod = "POST";
  @observable accessor selectedOption: ProviderValue = autoDetectPrometheus;
  @observable accessor loading = true;
  readonly initialFilesystemMountpoints = initialFilesystemMountpoints;
  readonly loadedOptions = observable.map<string, MetricProviderInfo>();

  @computed get options(): SelectOption<ProviderValue>[] {
    return [
      {
        value: autoDetectPrometheus,
        label: "Auto Detect Prometheus",
        isSelected: autoDetectPrometheus === this.selectedOption,
      },
      ...Array.from(this.loadedOptions, ([id, provider]) => ({
        value: id,
        label: provider.name,
        isSelected: id === this.selectedOption,
      })),
    ];
  }

  constructor(props: ClusterPrometheusSettingProps & Dependencies) {
    super(props);
  }

  @computed get canEditPrometheusPath(): boolean {
    if (!this.selectedOption || this.selectedOption === autoDetectPrometheus) {
      return false;
    }

    return this.loadedOptions.get(this.selectedOption)?.isConfigurable ?? false;
  }

  @computed get isOpenShift(): boolean {
    return this.selectedOption === "openshift";
  }

  @computed get isGke(): boolean {
    return this.selectedOption === gkePrometheusProviderKind;
  }

  @computed get isMimir(): boolean {
    return this.selectedOption === "mimir";
  }

  @computed get isDirectMode(): boolean {
    return this.connectionMode === "direct";
  }

  componentDidMount() {
    // Capture the cluster before the autorun: mobx-react 9 forbids reading
    // this.props inside a derivation (the autorun below).
    const { cluster } = this.props;

    this.disposers.push(
      autorun(() => {
        const { prometheus, prometheusProvider, filesystemMountpoints, prometheusRequestMethod } = cluster.preferences;

        if (prometheus) {
          const prefix = prometheus.prefix || "";

          this.path =
            prometheus.namespace && prometheus.service
              ? `${prometheus.namespace}/${prometheus.service}:${prometheus.port}`
              : "";
          this.customPrefix = prefix;
          this.useHttps = Boolean(prometheus.https);
          this.directUrl = prometheus.directUrl || "";
          this.bearerToken = prometheus.bearerToken || "";

          const headers = prometheus.customHeaders || {};

          this.anonymousTenant = Object.entries(headers).some(
            ([key, value]) => key.toLowerCase() === "x-scope-orgid" && value === "anonymous",
          );

          const nonOrgIdHeaders = Object.entries(headers)
            .filter(([key, value]) => key.toLowerCase() !== "x-scope-orgid" || value !== "anonymous")
            .map(([key, value]) => ({ id: this.nextHeaderId++, key, value }));

          this.customHeaders.replace(nonOrgIdHeaders);
          this.connectionMode = prometheus.directUrl ? "direct" : "service";
        } else {
          this.path = "";
          this.customPrefix = "";
          this.useHttps = false;
          this.directUrl = "";
          this.bearerToken = "";
          this.anonymousTenant = false;
          this.customHeaders.clear();
          this.connectionMode = "service";
        }

        this.requestMethod = prometheusRequestMethod === "GET" ? "GET" : "POST";

        if (prometheusProvider) {
          this.selectedOption =
            this.options.find((opt) => opt.value === prometheusProvider.type)?.value ?? autoDetectPrometheus;
        } else {
          this.selectedOption = autoDetectPrometheus;
        }

        if (filesystemMountpoints) {
          this.mountpoints = filesystemMountpoints;
        }
      }),
    );

    this.disposers.push(
      reaction(
        () => cluster.preferences.mimirClusterFilter,
        (filter) => {
          if (this.updatingMimirFilter) {
            return;
          }

          this.mimirFilterLabel = filter?.label ?? "";
          this.mimirFilterValue = filter?.value ?? "";
        },
        { fireImmediately: true },
      ),
    );

    this.props.requestMetricsProviders().then((values) => {
      this.loading = false;
      this.loadedOptions.replace(values.map((provider) => [provider.id, provider]));
    });
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  private sanitizePrefix(prefix: string): string {
    const trimmed = prefix.trim();

    if (!trimmed) return "";

    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }

  buildCustomHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {};

    if (this.anonymousTenant) {
      headers["X-Scope-OrgID"] = "anonymous";
    }

    for (const { key, value } of this.customHeaders) {
      const trimmedKey = key.trim();

      if (trimmedKey) {
        headers[trimmedKey] = value;
      }
    }

    return headers;
  };

  parsePrometheusPath = (): PrometheusConfig | undefined => {
    if (!this.selectedOption) {
      return undefined;
    }

    const prefix = this.sanitizePrefix(this.customPrefix);
    const allHeaders = this.buildCustomHeaders();
    const trimmedDirectUrl = this.directUrl.trim();

    // For directUrl-only providers (OpenShift, Mimir) allow saving without a service path
    if (trimmedDirectUrl) {
      const parsed = this.path ? this.path.split(/\/|:/, 3) : [];

      return buildPrometheusConfig(parsed, prefix, this.useHttps, trimmedDirectUrl, this.bearerToken, allHeaders);
    }

    if (!this.path) {
      if (!prefix && !this.useHttps && !this.bearerToken && Object.keys(allHeaders).length === 0) {
        return undefined;
      }

      return buildPrometheusConfig([], prefix, this.useHttps, undefined, this.bearerToken, allHeaders);
    }

    const parsed = this.path.split(/\/|:/, 3);

    if (!parsed[0] || !parsed[1] || !parsed[2]) {
      return undefined;
    }

    return buildPrometheusConfig(parsed, prefix, this.useHttps, this.directUrl, this.bearerToken, allHeaders);
  };

  onSaveProvider = () => {
    this.props.cluster.preferences.prometheusProvider =
      typeof this.selectedOption === "string" ? { type: this.selectedOption } : undefined;
  };

  onSaveAll = () => {
    this.props.cluster.preferences.prometheus = this.parsePrometheusPath();
  };

  onSaveMountpoints = () => {
    this.props.cluster.preferences.filesystemMountpoints = this.mountpoints;
  };

  onSaveMimirFilter = () => {
    const label = this.mimirFilterLabel.trim();
    const value = this.mimirFilterValue;

    this.updatingMimirFilter = true;

    try {
      if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(label) && label !== "__name__" && value) {
        this.props.cluster.preferences.mimirClusterFilter = { label, value };
      } else {
        this.props.cluster.preferences.mimirClusterFilter = undefined;
      }
    } finally {
      this.updatingMimirFilter = false;
    }
  };

  onSaveRequestMethod = () => {
    this.props.cluster.preferences.prometheusRequestMethod = this.requestMethod;
  };

  renderGkeHint() {
    const { openLinkInBrowser, productName } = this.props;

    return (
      <span data-testid="cluster-prometheus-gke-hint">
        {`An address to the Google Managed Prometheus frontend (<namespace>/<service>:<port>), the query proxy that reads the GKE system metrics of the project. If left empty, ${productName} looks for a service named ${gmpFrontendServiceNames.join(" or ")} in the namespaces ${gmpFrontendNamespaces.join(", ")}, then for a service labeled app=${gmpFrontendAppLabels.join(" or app=")} in any namespace, and uses the first one whose pods run ${gmpFrontendImage}, on its port named "web" or else its first port. The metrics of every cluster of the project are shown unless that service has the annotation ${gkeClusterNameAnnotation} with the name of the GKE cluster. `}
        {"The frontend has to be deployed in the cluster with a Google service account that can read the metrics: see "}
        <a
          href={gmpFrontendDocumentationUrl}
          onClick={(event) => {
            event.preventDefault();
            void openLinkInBrowser(gmpFrontendDocumentationUrl);
          }}
        >
          the Google Cloud documentation
        </a>
        .
      </span>
    );
  }

  render() {
    return (
      <>
        <section>
          <SubTitle title="Prometheus" />
          {this.loading ? (
            <Spinner />
          ) : (
            <>
              <Select
                id="cluster-prometheus-settings-input"
                value={this.selectedOption}
                onChange={(option) => {
                  this.selectedOption = option?.value ?? autoDetectPrometheus;
                  this.onSaveProvider();
                }}
                options={this.options}
                themeName="lens"
              />
              <small className="hint">
                What query format is used to fetch metrics from Prometheus. Select &quot;OpenShift&quot; for
                OpenShift/OKD clusters, or &quot;Mimir&quot; for Grafana Mimir deployments.
              </small>
            </>
          )}
        </section>
        {this.canEditPrometheusPath && (
          <>
            {!this.isOpenShift && (
              <>
                <hr />
                <section>
                  <SubTitle title="Connection mode" />
                  <Select
                    id="mimir-connection-mode"
                    value={this.connectionMode}
                    onChange={(option) => {
                      this.connectionMode = option?.value ?? "direct";

                      // Saving the external mode now would store a configuration without its URL, which is not
                      // typed yet, and reloading it would switch back to the service: the URL saves it on blur.
                      if (this.connectionMode === "service") {
                        this.directUrl = "";
                        this.onSaveAll();
                      }
                    }}
                    options={[
                      { value: "service" as const, label: "In-cluster K8s service", isSelected: !this.isDirectMode },
                      { value: "direct" as const, label: "External URL", isSelected: this.isDirectMode },
                    ]}
                    themeName="lens"
                  />
                  <small className="hint">
                    Choose how to reach Prometheus. Use &quot;External URL&quot; for a remote endpoint accessible over
                    the network, or &quot;In-cluster K8s service&quot; for a service in the cluster.
                  </small>
                </section>
                {this.isMimir && (
                  <>
                    <hr />
                    <section>
                      <SubTitle title="Cluster label filter" />
                      <Input
                        theme="round-black"
                        placeholder="Cluster label name (e.g. cluster)"
                        value={this.mimirFilterLabel}
                        onChange={(value) => (this.mimirFilterLabel = value)}
                        onBlur={this.onSaveMimirFilter}
                      />
                      <Input
                        theme="round-black"
                        placeholder="Cluster label value"
                        value={this.mimirFilterValue}
                        onChange={(value) => (this.mimirFilterValue = value)}
                        onBlur={this.onSaveMimirFilter}
                      />
                      <small className="hint">
                        Optional exact-match label added to every series in generated Mimir queries. Both fields are
                        required; clear both to remove the filter. Raw PromQL is not filtered. All relevant series must
                        carry the label. The filter is not a security boundary.
                      </small>
                      {(this.mimirFilterLabel || this.mimirFilterValue) &&
                        (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(this.mimirFilterLabel.trim()) ||
                          this.mimirFilterLabel.trim() === "__name__" ||
                          !this.mimirFilterValue) && (
                          <small className="hint">Enter a valid label name and a value to save the filter.</small>
                        )}
                    </section>
                  </>
                )}
              </>
            )}
            {!this.isOpenShift && this.isDirectMode ? (
              <>
                <hr />
                <section>
                  <SubTitle title="Prometheus endpoint URL" />
                  <Input
                    theme="round-black"
                    value={this.directUrl}
                    onChange={(value) => (this.directUrl = value)}
                    onBlur={this.onSaveAll}
                    placeholder="https://mimir.example.com"
                  />
                  <small className="hint">
                    The URL of your Prometheus query endpoint. Queries are sent directly to this URL, bypassing the
                    Kubernetes API service proxy.
                  </small>
                </section>
                <hr />
                <section>
                  <SubTitle title="Use HTTPS" />
                  <Checkbox
                    label="Upgrade http:// to https:// automatically"
                    value={this.useHttps}
                    onChange={(checked) => {
                      this.useHttps = checked;
                      this.onSaveAll();
                    }}
                  />
                  <small className="hint">
                    When enabled, automatically upgrades http:// endpoint URLs to https://. Recommended for external
                    endpoints.
                  </small>
                </section>
              </>
            ) : !this.isMimir ? (
              <>
                <hr />
                <section>
                  <SubTitle title="Prometheus service address" />
                  <Input
                    theme="round-black"
                    value={this.path}
                    onChange={(value) => (this.path = value)}
                    onBlur={this.onSaveAll}
                    placeholder="<namespace>/<service>:<port>"
                  />
                  <small className="hint">
                    {this.isOpenShift
                      ? `An address to the Prometheus service (<namespace>/<service>:<port>). For OpenShift this is typically openshift-monitoring/prometheus-k8s:9091. Can be left empty when using a Prometheus ingress/route.`
                      : this.isGke
                        ? this.renderGkeHint()
                        : `An address to an existing Prometheus installation (<namespace>/<service>:<port>). ${this.props.productName} tries to auto-detect address if left empty.`}
                  </small>
                </section>
                <hr />
                <section>
                  <SubTitle title="Prometheus HTTPS requests" />
                  <Checkbox
                    label={`Use HTTPS for Prometheus requests`}
                    value={this.useHttps}
                    onChange={(checked) => {
                      this.useHttps = checked;
                      this.onSaveAll();
                    }}
                  />
                  <small className="hint">
                    {this.isOpenShift
                      ? "Enable HTTPS for the Kubernetes API service proxy path. Not needed when using a Prometheus ingress/route (the route URL scheme is used instead)."
                      : "Externally hosted Prometheus might listen using HTTPS. Usually this is not needed."}
                  </small>
                </section>
              </>
            ) : (
              <>
                <hr />
                <section>
                  <SubTitle title="Mimir service address" />
                  <Input
                    theme="round-black"
                    value={this.path}
                    onChange={(value) => (this.path = value)}
                    onBlur={this.onSaveAll}
                    placeholder="<namespace>/<service>:<port>"
                  />
                  <small className="hint">
                    An address to the Mimir query-frontend service inside the cluster
                    (&lt;namespace&gt;/&lt;service&gt;:&lt;port&gt;).
                  </small>
                </section>
                <hr />
                <section>
                  <SubTitle title="HTTPS requests" />
                  <Checkbox
                    label="Use HTTPS for Prometheus requests"
                    value={this.useHttps}
                    onChange={(checked) => {
                      this.useHttps = checked;
                      this.onSaveAll();
                    }}
                  />
                  <small className="hint">
                    Enable HTTPS for the Kubernetes API service proxy path. Usually this is not needed.
                  </small>
                </section>
              </>
            )}
            <hr />
            <section>
              <SubTitle title="Custom path prefix" />
              <Input
                theme="round-black"
                value={this.customPrefix}
                onChange={(value) => (this.customPrefix = value)}
                onBlur={this.onSaveAll}
                placeholder="/prometheus"
              />
              <small className="hint">
                An optional path prefix added to all Prometheus requests. Useful if Prometheus expects e.g. /prometheus
                to be added to all requests.
                {this.isMimir &&
                  " A discovered Mimir service defaults to /prometheus; to use no prefix, enter its service address explicitly."}
              </small>
            </section>
            {this.isOpenShift && (
              <>
                <hr />
                <section>
                  <SubTitle title="Prometheus ingress/route" />
                  <Input
                    theme="round-black"
                    value={this.directUrl}
                    onChange={(value) => (this.directUrl = value)}
                    onBlur={this.onSaveAll}
                    placeholder="https://prometheus-k8s-openshift-monitoring.apps.example.com"
                  />
                  <small className="hint">
                    The external URL (OpenShift Route or Ingress) to the Prometheus instance. This connects directly to
                    Prometheus, bypassing the Kubernetes API service proxy which cannot forward authentication headers.
                    Find the route with: oc get route prometheus-k8s -n openshift-monitoring -o
                    jsonpath=&apos;https://&#123;.spec.host&#125;&apos;
                  </small>
                </section>
                <hr />
                <section>
                  <SubTitle title="Bearer token" />
                  <Input
                    theme="round-black"
                    type="password"
                    value={this.bearerToken}
                    onChange={(value) => (this.bearerToken = value)}
                    onBlur={this.onSaveAll}
                    placeholder="eyJhbGciOi..."
                  />
                  <small className="hint">
                    Service account bearer token for authenticating to Prometheus. On OpenShift, Prometheus requires
                    authentication via kube-rbac-proxy. Generate a long-lived token with: oc create token
                    &lt;service-account&gt; -n openshift-monitoring --duration=8760h
                  </small>
                </section>
              </>
            )}
            {this.isMimir && (
              <>
                <hr />
                <section>
                  <SubTitle title="Tenant" />
                  <Checkbox
                    label="Anonymous tenant (send X-Scope-OrgID: anonymous)"
                    value={this.anonymousTenant}
                    onChange={(checked) => {
                      this.anonymousTenant = checked;
                      this.onSaveAll();
                    }}
                  />
                  <small className="hint">
                    Enable this when Mimir is configured without authentication. Adds the{" "}
                    <code>X-Scope-OrgID: anonymous</code> header required by multi-tenant Mimir instances running in
                    no-auth mode.
                  </small>
                </section>
              </>
            )}
            <hr />
            <section>
              <SubTitle title="Additional headers" />
              {this.customHeaders.map((header, index) => (
                <div key={header.id} style={{ display: "flex", gap: "8px", marginBottom: "8px", alignItems: "center" }}>
                  <Input
                    theme="round-black"
                    value={header.key}
                    onChange={(value) => (this.customHeaders[index].key = value)}
                    onBlur={this.onSaveAll}
                    placeholder="Header name"
                    style={{ flex: 1 }}
                  />
                  <Input
                    theme="round-black"
                    value={header.value}
                    onChange={(value) => (this.customHeaders[index].value = value)}
                    onBlur={this.onSaveAll}
                    placeholder="Header value"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => {
                      this.customHeaders.splice(index, 1);
                      this.onSaveAll();
                    }}
                    style={{ cursor: "pointer", padding: "4px 8px", color: "var(--colorError)" }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn-link"
                onClick={() => this.customHeaders.push({ id: this.nextHeaderId++, key: "", value: "" })}
                style={{ cursor: "pointer", padding: "4px 0" }}
              >
                + Add header
              </button>
              <br />
              <small className="hint">
                Custom HTTP headers sent with every metrics request. Useful for authentication tokens, routing, or
                tenant identification.
              </small>
            </section>
          </>
        )}
        <>
          <hr />
          <section>
            <SubTitle title="Prometheus request method" />
            <Select
              id="cluster-prometheus-request-method-input"
              value={this.requestMethod}
              onChange={(option) => {
                this.requestMethod = option?.value ?? "POST";
                this.onSaveRequestMethod();
              }}
              options={requestMethodOptions.map((option) => ({
                ...option,
                isSelected: option.value === this.requestMethod,
              }))}
              themeName="lens"
            />
            <small className="hint">
              Select how metrics queries are sent to Prometheus. Default is POST. Switch to GET only when your
              Prometheus/proxy setup requires it.
            </small>
          </section>
          <hr />
          <section>
            <SubTitle title="Filesystem mountpoints" />
            <Input
              theme="round-black"
              value={this.mountpoints}
              onChange={(value) => (this.mountpoints = value)}
              onBlur={this.onSaveMountpoints}
              placeholder={this.initialFilesystemMountpoints}
            />
            <small className="hint">
              {`A regexp for the label with the filesystem mountpoints that will create a graph for disk usage. For the root disk only use "/" and for all disks use ".*".`}
            </small>
          </section>
        </>
      </>
    );
  }
}

export const ClusterPrometheusSetting = withInjectables<Dependencies, ClusterPrometheusSettingProps>(
  NonInjectedClusterPrometheusSetting,
  {
    getProps: (di, props) => ({
      ...props,
      productName: di.inject(productNameInjectable),
      requestMetricsProviders: di.inject(requestMetricsProvidersInjectable),
      openLinkInBrowser: di.inject(openLinkInBrowserInjectable),
    }),
  },
);
