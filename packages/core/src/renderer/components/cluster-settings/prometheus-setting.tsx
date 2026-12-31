/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  defaultPrometheusNamespaces,
  getPrometheusNamespaces,
  gkeClusterNameAnnotation,
  gkePrometheusProviderKind,
  gmpFrontendAppLabels,
  gmpFrontendDocumentationUrl,
  gmpFrontendImage,
  gmpFrontendServiceNames,
  mimirProviderKind,
  victoriaMetricsHelmProviderKind,
  victoriaMetricsOperatorProviderKind,
} from "@freelensapp/prometheus";
import { Spinner } from "@freelensapp/spinner";
import { withInjectables } from "@ogre-tools/injectable-react";
import { autorun, computed, observable, reaction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { getPrometheusServiceSource } from "../../../common/cluster/prometheus-service-source";
import { initialFilesystemMountpoints } from "../../../common/cluster-types";
import requestMetricsProvidersInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import openLinkInBrowserInjectable from "../../../common/utils/open-link-in-browser.injectable";
import productNameInjectable from "../../../common/vars/product-name.injectable";
import { SecretField } from "../../../features/address-bound-secrets/renderer/secret-field";
import { parseExternalPrometheusUrl } from "../../../features/cluster/external-prometheus-secret/common/parse-external-url";
import requestExternalPrometheusSecretInjectable from "../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";
import { originOfDirectUrl } from "../../../features/cluster/openshift-prometheus-token/common/origin-of-direct-url";
import requestOpenShiftPrometheusTokenInjectable from "../../../features/cluster/openshift-prometheus-token/renderer/request-openshift-prometheus-token.injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import { Checkbox } from "../checkbox";
import { EditableList } from "../editable-list";
import { Input } from "../input";
import { systemNames } from "../input/input_validators";
import { SubTitle } from "../layout/sub-title";
import { Select } from "../select";
import { ExternalPrometheusAuthSetting } from "./external-prometheus-auth";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPrometheusPreferences } from "../../../common/cluster-types";
import type {
  MetricProviderInfo,
  RequestMetricsProviders,
} from "../../../common/k8s-api/endpoints/metrics.api/request-providers.injectable";
import type { OpenLinkInBrowser } from "../../../common/utils/open-link-in-browser.injectable";
import type { RequestExternalPrometheusSecret } from "../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";
import type { RequestOpenShiftPrometheusToken } from "../../../features/cluster/openshift-prometheus-token/renderer/request-openshift-prometheus-token.injectable";
import type { UserPreferencesState } from "../../../features/user-preferences/common/state.injectable";
import type { SelectOption } from "../select";

type PrometheusConfig = NonNullable<ClusterPrometheusPreferences["prometheus"]>;
type PrometheusRequestMethod = NonNullable<ClusterPrometheusPreferences["prometheusRequestMethod"]>;

function buildPrometheusConfig(
  parsed: string[],
  prefix: string,
  https: boolean,
  directUrl?: string,
  bearerToken?: string,
  externalUrl?: string,
  externalAuth?: PrometheusConfig["externalAuth"],
): PrometheusConfig {
  return {
    namespace: parsed[0] || "",
    service: parsed[1] || "",
    port: parseInt(parsed[2]) || 0,
    prefix,
    https,
    directUrl: directUrl || undefined,
    bearerToken: bearerToken || undefined,
    externalUrl: externalUrl || undefined,
    externalAuth: externalUrl ? externalAuth : undefined,
  };
}

const isValidMimirFilter = (label: string, value: string) =>
  /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(label) && label !== "__name__" && Boolean(value);

type ConnectionMode = "service" | "external";

export interface ClusterPrometheusSettingProps {
  cluster: Cluster;
}

const autoDetectPrometheus = Symbol("auto-detect-prometheus");

type ProviderValue = typeof autoDetectPrometheus | string;

interface Dependencies {
  productName: string;
  requestMetricsProviders: RequestMetricsProviders;
  openLinkInBrowser: OpenLinkInBrowser;
  userPreferences: UserPreferencesState;
  requestExternalPrometheusSecret: RequestExternalPrometheusSecret;
  requestOpenShiftPrometheusToken: RequestOpenShiftPrometheusToken;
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
  private savingMimirFilter = false;

  @observable accessor mountpoints = "";
  @observable accessor path = ""; // <namespace>/<service>:<port>
  @observable accessor customPrefix = ""; // e.g. "/prometheus"
  @observable accessor useHttps = false; // whether to use https scheme for service proxy
  @observable accessor directUrl = ""; // direct URL to Prometheus (bypasses K8s service proxy)
  @observable accessor externalUrl = ""; // URL of a Prometheus API outside the cluster, for all but OpenShift
  @observable accessor connectionMode: ConnectionMode = "service";
  @observable accessor mimirFilterLabel = "";
  @observable accessor mimirFilterValue = "";
  @observable accessor mimirTenant = ""; // the tenant that the requests to Mimir name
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

  @computed get isExternal(): boolean {
    return !this.isOpenShift && this.connectionMode === "external";
  }

  @computed get externalUrlError(): string | undefined {
    if (!this.externalUrl.trim()) {
      return undefined;
    }

    try {
      parseExternalPrometheusUrl(this.externalUrl.trim());
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }

    return undefined;
  }

  @computed get isMimir(): boolean {
    return this.selectedOption === mimirProviderKind;
  }

  /**
   * What a VictoriaMetrics provider reads, and what the other one is for: both can have been installed with Helm.
   */
  @computed get victoriaMetricsInstallation(): string | undefined {
    switch (this.selectedOption) {
      case victoriaMetricsOperatorProviderKind:
        return "VictoriaMetrics managed by its operator, as with the chart victoria-metrics-k8s-stack. For the charts victoria-metrics-single and victoria-metrics-cluster select VictoriaMetrics Helm.";
      case victoriaMetricsHelmProviderKind:
        return "VictoriaMetrics installed with the chart victoria-metrics-single or victoria-metrics-cluster. For the chart victoria-metrics-k8s-stack select VictoriaMetrics Operator.";
      default:
        return undefined;
    }
  }

  componentDidMount() {
    // Capture the cluster before the autorun: mobx-react 9 forbids reading
    // this.props inside a derivation (the autorun below).
    const { cluster } = this.props;

    this.disposers.push(
      autorun(() => {
        const { prometheus, prometheusProvider, filesystemMountpoints, prometheusRequestMethod, mimirTenant } =
          cluster.preferences;

        if (prometheus) {
          const prefix = prometheus.prefix || "";

          this.path =
            prometheus.namespace && prometheus.service
              ? `${prometheus.namespace}/${prometheus.service}:${prometheus.port}`
              : "";
          this.customPrefix = prefix;
          this.useHttps = Boolean(prometheus.https);
          this.directUrl = prometheus.directUrl || "";
        } else {
          this.path = "";
          this.customPrefix = "";
          this.useHttps = false;
          this.directUrl = "";
        }

        this.requestMethod = prometheusRequestMethod === "GET" ? "GET" : "POST";
        this.mimirTenant = mimirTenant ?? "";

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
        () => cluster.preferences.prometheus?.externalUrl ?? "",
        (externalUrl) => {
          // Only when the stored URL changes, and not on every sync of the settings: the external mode is stored with its
          // URL, so until then it has to stay chosen, with what is typed so far.
          this.externalUrl = externalUrl;
          this.connectionMode = externalUrl ? "external" : "service";
        },
        { fireImmediately: true },
      ),
    );

    this.disposers.push(
      reaction(
        () => cluster.preferences.mimirClusterFilter,
        (filter) => {
          // Half of a filter is not stored, and has to stay in its field while the other half is typed.
          if (!this.savingMimirFilter) {
            this.mimirFilterLabel = filter?.label ?? "";
            this.mimirFilterValue = filter?.value ?? "";
          }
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
    if (!prefix) return "";
    return prefix.startsWith("/") ? prefix : `/${prefix}`;
  }

  parsePrometheusPath = (): PrometheusConfig | undefined => {
    if (!this.selectedOption) {
      return undefined;
    }

    const prefix = this.sanitizePrefix(this.customPrefix);

    // OpenShift does not use the external URL, but keeps it for the other providers.
    const externalUrl = this.isExternal || this.isOpenShift ? this.externalUrl.trim() : "";
    const parsed = this.path.split(/\/|:/, 3);
    const hasServiceAddress = Boolean(parsed[0] && parsed[1] && parsed[2]);

    // The direct URL is enough for OpenShift, and the external URL for the other providers. Each keeps the one of the
    // other for when the user goes back.
    if (!hasServiceAddress && !externalUrl && !this.directUrl) {
      return undefined;
    }

    return buildPrometheusConfig(
      hasServiceAddress || (this.isOpenShift && this.directUrl) ? parsed : [],
      prefix,
      this.useHttps,
      this.directUrl,
      this.tokenInSettings,
      externalUrl,
      this.props.cluster.preferences.prometheus?.externalAuth,
    );
  };

  /**
   * The token that could not be moved out of the settings, as long as the direct URL has the origin it is stored with:
   * a token is never sent to another host.
   */
  private get tokenInSettings(): string | undefined {
    const { bearerToken, directUrl } = this.props.cluster.preferences.prometheus ?? {};
    const isSameHost =
      this.directUrl === (directUrl ?? "") ||
      (originOfDirectUrl(directUrl) !== undefined &&
        originOfDirectUrl(directUrl) === originOfDirectUrl(this.directUrl));

    return isSameHost ? bearerToken : undefined;
  }

  private removeTokenFromSettings() {
    const { cluster } = this.props;

    if (cluster.preferences.prometheus?.bearerToken) {
      cluster.preferences.prometheus = { ...cluster.preferences.prometheus, bearerToken: undefined };
    }
  }

  onSaveProvider = () => {
    this.props.cluster.preferences.prometheusProvider =
      typeof this.selectedOption === "string" ? { type: this.selectedOption } : undefined;
  };

  onSaveAll = () => {
    const { cluster, requestExternalPrometheusSecret, requestOpenShiftPrometheusToken } = this.props;

    // A URL with a password in it must not reach the settings, which are stored in clear text.
    if (this.isExternal && this.externalUrlError) {
      return;
    }

    const previous = cluster.preferences.prometheus;
    const current = this.parsePrometheusPath();

    cluster.preferences.prometheus = current;

    // A secret goes away with the URL it belongs to.
    if (previous?.externalUrl && !current?.externalUrl) {
      void requestExternalPrometheusSecret({ operation: "delete", clusterId: cluster.id });
    }

    if (previous?.directUrl && !current?.directUrl) {
      void requestOpenShiftPrometheusToken({ operation: "delete", clusterId: cluster.id });
    }
  };

  onSaveMountpoints = () => {
    this.props.cluster.preferences.filesystemMountpoints = this.mountpoints;
  };

  onSaveRequestMethod = () => {
    this.props.cluster.preferences.prometheusRequestMethod = this.requestMethod;
  };

  onSaveMimirTenant = () => {
    this.props.cluster.preferences.mimirTenant = this.mimirTenant.trim() || undefined;
  };

  onSaveMimirFilter = () => {
    const label = this.mimirFilterLabel.trim();
    const value = this.mimirFilterValue;

    this.savingMimirFilter = true;

    try {
      this.props.cluster.preferences.mimirClusterFilter = isValidMimirFilter(label, value)
        ? { label, value }
        : undefined;
    } finally {
      this.savingMimirFilter = false;
    }
  };

  private get serviceSource() {
    const { cluster, userPreferences } = this.props;

    return getPrometheusServiceSource(cluster.preferences, userPreferences.autoDetectPrometheus);
  }

  /**
   * Stores the list only when it differs from the default one, so that a cluster without a changed list follows a later
   * change of the default. An empty list is the default one as well.
   */
  onSaveNamespaces = (namespaces: string[]) => {
    const isDefault =
      namespaces.length === defaultPrometheusNamespaces.length &&
      namespaces.every((namespace, index) => namespace === defaultPrometheusNamespaces[index]);

    this.props.cluster.preferences.prometheusNamespaces = namespaces.length === 0 || isDefault ? undefined : namespaces;
  };

  renderNamespaces() {
    const { cluster, productName } = this.props;

    if (this.loading || this.isExternal || this.serviceSource !== "lookup") {
      return null;
    }

    const namespaces = getPrometheusNamespaces(cluster.preferences.prometheusNamespaces);

    return (
      <>
        <hr />
        <section data-testid="cluster-prometheus-namespaces">
          <SubTitle title="Namespaces to search" id="prometheus-namespaces" />
          <EditableList
            placeholder="Add new namespaces (comma-separated)..."
            separator=","
            add={(added) =>
              // Read again, as the list adds each of the comma-separated names on its own.
              this.onSaveNamespaces([
                ...new Set([...getPrometheusNamespaces(cluster.preferences.prometheusNamespaces), added]),
              ])
            }
            validators={systemNames}
            items={[...namespaces]}
            remove={({ oldItem }) => this.onSaveNamespaces(namespaces.filter((namespace) => namespace !== oldItem))}
            inputTheme="round-black"
          />
          <small className="hint">
            {`${productName} looks for the Prometheus service only in these namespaces, in this order, and skips the ones that do not exist or that you may not read. The providers OpenShift, Lens and Stacklight look only in the namespace of their own, when it is in the list. Remove all namespaces to go back to the default list.`}
          </small>
        </section>
      </>
    );
  }

  renderGkeHint() {
    const { openLinkInBrowser, productName } = this.props;

    return (
      <span data-testid="cluster-prometheus-gke-hint">
        {`An address to the Google Managed Prometheus frontend (<namespace>/<service>:<port>), the query proxy that reads the GKE system metrics of the project. If left empty, ${productName} looks in the namespaces to search for a service named ${gmpFrontendServiceNames.join(" or ")}, then for a service labeled app=${gmpFrontendAppLabels.join(" or app=")}, and uses the first one whose pods run the image ${gmpFrontendImage}, from any registry, on its port named "web" or else its first port. ${productName} detects the GKE cluster from the metrics of the node the frontend runs on, and shows the metrics of that cluster only. If it cannot be detected, the metrics of every cluster of the project are shown, unless that service has the annotation ${gkeClusterNameAnnotation} with the name of the GKE cluster. The annotation also wins over a detected name. `}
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

  renderConnectionMode() {
    return (
      <>
        <hr />
        <section>
          <SubTitle title="Connection mode" />
          <Select<ConnectionMode, SelectOption<ConnectionMode>>
            id="cluster-prometheus-connection-mode-input"
            value={this.connectionMode}
            onChange={(option) => {
              this.connectionMode = option?.value ?? "service";

              // The external mode is stored with its URL, once that is typed.
              if (this.connectionMode === "service") {
                this.externalUrl = "";
                this.onSaveAll();
              }
            }}
            options={[
              { value: "service", label: "In-cluster service", isSelected: !this.isExternal },
              { value: "external", label: "External URL", isSelected: this.isExternal },
            ]}
            themeName="lens"
          />
          <small className="hint">
            How to reach Prometheus: a service in the cluster, through the Kubernetes API, or the URL of a Prometheus
            API outside of it, straight from this computer.
          </small>
        </section>
      </>
    );
  }

  renderExternalUrl() {
    return (
      <>
        <hr />
        <section>
          <SubTitle title="Prometheus external URL" />
          <Input
            theme="round-black"
            value={this.externalUrl}
            onChange={(value) => (this.externalUrl = value)}
            onBlur={this.onSaveAll}
            placeholder="https://prometheus.example.com"
          />
          {this.externalUrlError && (
            <small className="hint" role="alert">
              {this.externalUrlError}
            </small>
          )}
          <small className="hint">
            The URL of a Prometheus API with its whole path, without /api/v1.
            {this.victoriaMetricsInstallation &&
              " The URL of a vmselect ends with /select/<tenant>/prometheus, as /select/0/prometheus for the default tenant."}
            {this.isMimir && " The URL of Mimir ends with /prometheus."}
          </small>
        </section>
        <ExternalPrometheusAuthSetting cluster={this.props.cluster} />
      </>
    );
  }

  renderMimirFilter() {
    const isIncomplete =
      (this.mimirFilterLabel || this.mimirFilterValue) &&
      !isValidMimirFilter(this.mimirFilterLabel.trim(), this.mimirFilterValue);

    return (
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
            className="mt-4"
            theme="round-black"
            placeholder="Cluster label value"
            value={this.mimirFilterValue}
            onChange={(value) => (this.mimirFilterValue = value)}
            onBlur={this.onSaveMimirFilter}
          />
          <small className="hint">
            Shows only the metrics that have this label with this value, for a Mimir that holds the metrics of several
            clusters. All the metrics have to carry the label. The filter is not a security boundary.
          </small>
          {isIncomplete && <small className="hint">Enter a valid label name and a value to save the filter.</small>}
        </section>
      </>
    );
  }

  renderBearerToken() {
    const { cluster, requestOpenShiftPrometheusToken } = this.props;
    const clusterId = cluster.id;
    const { bearerToken, directUrl = "" } = cluster.preferences.prometheus ?? {};

    return (
      <SecretField
        title="Bearer token"
        secretName="token"
        subject={`${clusterId} ${directUrl}`}
        hasAddress={originOfDirectUrl(directUrl) !== undefined}
        isInSettings={Boolean(bearerToken)}
        requestStatus={() => requestOpenShiftPrometheusToken({ operation: "status", clusterId, directUrl })}
        storeSecret={async (token) => {
          const response = await requestOpenShiftPrometheusToken({ operation: "set", clusterId, directUrl, token });

          if (response.status === "fulfilled") {
            this.removeTokenFromSettings();
          }

          return response;
        }}
        removeSecret={() => {
          this.removeTokenFromSettings();

          return requestOpenShiftPrometheusToken({ operation: "delete", clusterId });
        }}
        data-testid="cluster-prometheus-bearer-token"
      >
        Service account bearer token for authenticating to Prometheus. On OpenShift, Prometheus requires authentication
        via kube-rbac-proxy. Generate a long-lived token with: oc create token &lt;service-account&gt; -n
        openshift-monitoring --duration=8760h
      </SecretField>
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
              {this.victoriaMetricsInstallation && <small className="hint">{this.victoriaMetricsInstallation}</small>}
              {this.isMimir && (
                <small className="hint">
                  Grafana Mimir, whose metrics are labeled as the ones of the Prometheus Helm chart. If they are labeled
                  as the ones of the Prometheus Operator, select Prometheus Operator, with the address of the gateway of
                  Mimir and the path prefix /prometheus, or with an external URL that ends with /prometheus.
                </small>
              )}
              {this.serviceSource === "none" && (
                <small className="hint" data-testid="cluster-prometheus-auto-detect-off">
                  Auto-detection of Prometheus is turned off in the preferences, so this cluster has no metrics until
                  you select a provider.
                </small>
              )}
            </>
          )}
        </section>
        {this.canEditPrometheusPath && !this.isOpenShift && this.renderConnectionMode()}
        {this.canEditPrometheusPath && this.isExternal && this.renderExternalUrl()}
        {this.canEditPrometheusPath && !this.isExternal && (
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
          </>
        )}
        {this.renderNamespaces()}
        {this.canEditPrometheusPath && (
          <>
            {!this.isExternal && (
              <>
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
            )}
            {!this.isExternal && (
              <>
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
                    An optional path prefix added to all Prometheus requests. Useful if Prometheus expects e.g.
                    /prometheus to be added to all requests.
                    {this.victoriaMetricsInstallation &&
                      " The address of a vmselect needs /select/<tenant>/prometheus, as /select/0/prometheus for the default tenant."}
                    {this.isMimir && " The address of Mimir needs /prometheus."}
                  </small>
                </section>
              </>
            )}
            {this.isMimir && this.renderMimirFilter()}
            {this.isMimir && (
              <>
                <hr />
                <section>
                  <SubTitle title="Mimir tenant" />
                  <Input
                    theme="round-black"
                    value={this.mimirTenant}
                    onChange={(value) => (this.mimirTenant = value)}
                    onBlur={this.onSaveMimirTenant}
                    placeholder="anonymous"
                    data-testid="cluster-prometheus-mimir-tenant"
                  />
                  <small className="hint">
                    The tenant whose metrics are shown, sent in the header X-Scope-OrgID. Can be left empty with the
                    gateway of the Mimir chart, which uses its default tenant then. Separate several tenants with | when
                    tenant federation is enabled in Mimir.
                  </small>
                </section>
              </>
            )}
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
                {this.renderBearerToken()}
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
      userPreferences: di.inject(userPreferencesStateInjectable),
      requestExternalPrometheusSecret: di.inject(requestExternalPrometheusSecretInjectable),
      requestOpenShiftPrometheusToken: di.inject(requestOpenShiftPrometheusTokenInjectable),
    }),
  },
);
