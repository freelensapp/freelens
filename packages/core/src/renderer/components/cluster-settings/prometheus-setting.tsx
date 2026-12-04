/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  azureManagedPrometheusDocumentationUrl,
  azurePrometheusProviderKind,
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
import { autorun, computed, observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { initialFilesystemMountpoints } from "../../../common/cluster-types";
import requestMetricsProvidersInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import openLinkInBrowserInjectable from "../../../common/utils/open-link-in-browser.injectable";
import productNameInjectable from "../../../common/vars/product-name.injectable";
import { Checkbox } from "../checkbox";
import { Input, InputValidators } from "../input";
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
  clusterName?: string,
): PrometheusConfig {
  return {
    namespace: parsed[0] || "",
    service: parsed[1] || "",
    port: parseInt(parsed[2]) || 0,
    prefix,
    https,
    directUrl: directUrl?.trim() || undefined,
    bearerToken: bearerToken?.trim() || undefined,
    clusterName: clusterName?.trim() || undefined,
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

  @observable accessor mountpoints = "";
  @observable accessor path = ""; // <namespace>/<service>:<port>
  @observable accessor customPrefix = ""; // e.g. "/prometheus"
  @observable accessor useHttps = false; // whether to use https scheme for service proxy
  @observable accessor directUrl = ""; // direct URL to Prometheus (bypasses K8s service proxy)
  @observable accessor bearerToken = ""; // bearer token for Prometheus authentication
  @observable accessor clusterName = ""; // optional cluster label filter for multi-cluster backends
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

  @computed get isAzure(): boolean {
    return this.selectedOption === azurePrometheusProviderKind;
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
          this.clusterName = prometheus.clusterName || "";
        } else {
          this.path = "";
          this.customPrefix = "";
          this.useHttps = false;
          this.directUrl = "";
          this.bearerToken = "";
          this.clusterName = "";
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

    this.props.requestMetricsProviders().then((values) => {
      this.loading = false;
      this.loadedOptions.replace(values.map((provider) => [provider.id, provider]));
    });
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  private sanitizePrefix(prefix: string): string {
    if (!prefix) return "";
    return prefix.startsWith("/") ? prefix : `/${prefix}`;
  }

  parsePrometheusPath = (): PrometheusConfig | undefined => {
    if (!this.selectedOption || this.selectedOption === autoDetectPrometheus) {
      return undefined;
    }

    const prefix = this.sanitizePrefix(this.customPrefix);
    const trimmedDirectUrl = this.isOpenShift || this.isAzure ? this.directUrl.trim() : "";
    const bearerToken = this.isOpenShift ? this.bearerToken : undefined;
    const clusterName = this.isAzure ? this.clusterName : undefined;
    const trimmedPath = this.path.trim();

    // For OpenShift and Azure Managed Prometheus, allow saving with just directUrl (no service path needed)
    if (trimmedDirectUrl) {
      const parsed = trimmedPath ? trimmedPath.split(/\/|:/, 3) : [];

      return buildPrometheusConfig(parsed, prefix, this.useHttps, trimmedDirectUrl, bearerToken, clusterName);
    }

    if (!trimmedPath) {
      return undefined;
    }

    const parsed = trimmedPath.split(/\/|:/, 3);

    if (!parsed[0] || !parsed[1] || !parsed[2]) {
      return undefined;
    }

    return buildPrometheusConfig(parsed, prefix, this.useHttps, undefined, bearerToken, clusterName);
  };

  onSaveProvider = () => {
    runInAction(() => {
      this.props.cluster.preferences.prometheusProvider =
        typeof this.selectedOption === "string" ? { type: this.selectedOption } : undefined;
      this.props.cluster.preferences.prometheus = this.parsePrometheusPath();
    });
  };

  onSaveAll = () => {
    this.props.cluster.preferences.prometheus = this.parsePrometheusPath();
  };

  onSaveMountpoints = () => {
    this.props.cluster.preferences.filesystemMountpoints = this.mountpoints;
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

  renderAzureHint() {
    const { openLinkInBrowser } = this.props;

    return (
      <span data-testid="cluster-prometheus-azure-hint">
        {
          "The Prometheus query endpoint of your Azure Monitor workspace. Find it in Azure Portal or with: az monitor account show --name <workspace> --resource-group <rg> --query metrics.prometheusQueryEndpoint -o tsv. Authentication uses Entra ID automatically via kubelogin (from your kubeconfig) or Azure CLI (az). See "
        }
        <a
          href={azureManagedPrometheusDocumentationUrl}
          onClick={(event) => {
            event.preventDefault();
            void openLinkInBrowser(azureManagedPrometheusDocumentationUrl);
          }}
        >
          the Azure Monitor documentation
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
                OpenShift/OKD clusters where Prometheus requires bearer token authentication.
              </small>
            </>
          )}
        </section>
        {this.canEditPrometheusPath && (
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
                    : this.isAzure
                      ? `Optional in-cluster Prometheus proxy service (<namespace>/<service>:<port>). Leave empty when using the Azure Monitor workspace query endpoint below.`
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
                {this.isOpenShift || this.isAzure
                  ? "Enable HTTPS for the Kubernetes API service proxy path. Not needed when using a direct URL (the endpoint URL scheme is used instead)."
                  : "Externally hosted Prometheus might listen using HTTPS. Usually this is not needed."}
              </small>
            </section>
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
            {this.isAzure && (
              <>
                <hr />
                <section>
                  <SubTitle title="Azure Monitor workspace query endpoint" />
                  <Input
                    theme="round-black"
                    value={this.directUrl}
                    onChange={(value) => (this.directUrl = value)}
                    onBlur={this.onSaveAll}
                    placeholder="https://<workspace>.<region>.prometheus.monitor.azure.com"
                    validators={this.directUrl.trim() ? InputValidators.isUrl : undefined}
                  />
                  <small className="hint">{this.renderAzureHint()}</small>
                </section>
                <hr />
                <section>
                  <SubTitle title="Cluster name filter (optional)" />
                  <Input
                    theme="round-black"
                    value={this.clusterName}
                    onChange={(value) => (this.clusterName = value)}
                    onBlur={this.onSaveAll}
                    placeholder="my-aks-cluster"
                    disabled={!this.directUrl.trim() && !this.path.trim()}
                  />
                  <small className="hint">
                    When multiple clusters send metrics to the same Azure Monitor workspace, enter the cluster name to
                    filter queries by the cluster label. Configure a workspace query endpoint or proxy service address
                    first.
                  </small>
                </section>
              </>
            )}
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
