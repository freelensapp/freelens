/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { disposer, isDefined, isRequestError } from "@freelensapp/utilities";
import { ApiException, type KubeConfig } from "@kubernetes/client-node";
import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { limitAsync } from "es-toolkit";
import { compareStructural, reaction, runInAction } from "mobx";
import { ClusterMetadataKey, ClusterStatus } from "../../common/cluster-types";
import broadcastMessageInjectable from "../../common/ipc/broadcast-message.injectable";
import { clusterListNamespaceForbiddenChannel } from "../../common/ipc/cluster";
import { formatKubeApiResource } from "../../common/rbac";
import { replaceObservableObject } from "../../common/utils/replace-observable-object";
import clusterVersionDetectorInjectable from "../cluster-detectors/cluster-version-detector.injectable";
import detectClusterMetadataInjectable from "../cluster-detectors/detect-cluster-metadata.injectable";
import azurePrometheusTokenProviderInjectable from "../prometheus/get-azure-prometheus-token.injectable";
import { afterClusterActivationInjectionToken } from "./after-cluster-activation";
import broadcastConnectionUpdateInjectable from "./broadcast-connection-update.injectable";
import createAuthorizationApiInjectable from "./create-authorization-api.injectable";
import createCanIInjectable from "./create-can-i.injectable";
import createCoreApiInjectable from "./create-core-api.injectable";
import createRequestNamespaceListPermissionsInjectable from "./create-request-namespace-list-permissions.injectable";
import freelensK8sProxyManagerInjectable from "./freelens-k8s-proxy-manager.injectable";
import createListNamespacesInjectable from "./list-namespaces.injectable";
import loadKubeconfigInjectable from "./load-kubeconfig.injectable";
import loadProxyKubeconfigInjectable from "./load-proxy-kubeconfig.injectable";
import prometheusHandlerInjectable from "./prometheus-handler/prometheus-handler.injectable";
import removeProxyKubeconfigInjectable from "./remove-proxy-kubeconfig.injectable";
import requestApiResourcesInjectable from "./request-api-resources.injectable";

import type { Logger } from "@freelensapp/logger";

import type { Cluster } from "../../common/cluster/cluster";
import type { BroadcastMessage } from "../../common/ipc/broadcast-message.injectable";
import type { KubeApiResource } from "../../common/rbac";
import type { DetectClusterMetadata } from "../cluster-detectors/detect-cluster-metadata.injectable";
import type { FallibleOnlyClusterMetadataDetector } from "../cluster-detectors/token";
import type { AzurePrometheusTokenProvider } from "../prometheus/get-azure-prometheus-token.injectable";
import type { AfterClusterActivation } from "./after-cluster-activation";
import type { BroadcastConnectionUpdate } from "./broadcast-connection-update.injectable";
import type { CreateAuthorizationApi } from "./create-authorization-api.injectable";
import type { CreateCanI } from "./create-can-i.injectable";
import type { CreateCoreApi } from "./create-core-api.injectable";
import type {
  CreateRequestNamespaceListPermissions,
  RequestNamespaceListPermissions,
} from "./create-request-namespace-list-permissions.injectable";
import type { FreelensK8sProxyManager } from "./freelens-k8s-proxy-manager.injectable";
import type { CreateListNamespaces } from "./list-namespaces.injectable";
import type { LoadKubeconfig } from "./load-kubeconfig.injectable";
import type { LoadProxyKubeconfig } from "./load-proxy-kubeconfig.injectable";
import type { ClusterPrometheusHandler } from "./prometheus-handler/prometheus-handler";
import type { RemoveProxyKubeconfig } from "./remove-proxy-kubeconfig.injectable";
import type { RequestApiResources } from "./request-api-resources.injectable";

interface Dependencies {
  readonly logger: Logger;
  readonly prometheusHandler: ClusterPrometheusHandler;
  readonly azurePrometheusTokenProvider: AzurePrometheusTokenProvider;
  readonly freelensK8sProxyManager: FreelensK8sProxyManager;
  readonly clusterVersionDetector: FallibleOnlyClusterMetadataDetector;
  createCanI: CreateCanI;
  requestApiResources: RequestApiResources;
  createRequestNamespaceListPermissions: CreateRequestNamespaceListPermissions;
  createAuthorizationApi: CreateAuthorizationApi;
  createCoreApi: CreateCoreApi;
  createListNamespaces: CreateListNamespaces;
  detectClusterMetadata: DetectClusterMetadata;
  broadcastMessage: BroadcastMessage;
  broadcastConnectionUpdate: BroadcastConnectionUpdate;
  loadProxyKubeconfig: LoadProxyKubeconfig;
  removeProxyKubeconfig: RemoveProxyKubeconfig;
  loadKubeconfig: LoadKubeconfig;
  afterActivation: () => AfterClusterActivation[];
}

/**
 * Automatic refreshes stop after this many consecutive authentication failures,
 * until the user reconnects: exec credential plugins (kubelogin, oidc-login...)
 * may open a browser tab at every attempt, and the 30s refresh timer would
 * otherwise pile up tabs while the user is away.
 */
const maxAutoAuthRetries = 3;

/** Delay before the next automatic attempt after the n-th consecutive failure: 1 min, then 5 min. */
const authBackoffIntervalsMs = [60_000, 300_000];

/**
 * The proxy reports a credential plugin failure with the client-go wording,
 * e.g. "getting credentials: exec: executable kubelogin failed with exit code 1".
 */
const credentialPluginErrorPatterns = [/getting credentials/i, /exec plugin/i, /credential plugin/i];

function isCredentialPluginError(message: string): boolean {
  return credentialPluginErrorPatterns.some((pattern) => pattern.test(message));
}

/**
 * A request cut by the k8sRequest timeout rejects with the abort reason string
 * ("Operation timed out: ..."), or with an AbortError when aborted without a reason.
 */
function isTimeoutError(error: unknown): boolean {
  if (typeof error === "string") {
    return /timed out|aborted/i.test(error);
  }

  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError" || /timed out/i.test(error.message))
  );
}

export type { ClusterConnection };

class ClusterConnection {
  protected readonly eventsDisposer = disposer();

  protected activated = false;

  /**
   * The activation in progress. Concurrent calls join it, or wait for it when
   * forced, so that two of them never restart freelens-k8s-proxy at once.
   */
  private activation: Promise<void> | undefined;

  /** Consecutive authentication failures of the automatic refresh, see maxAutoAuthRetries. */
  private consecutiveAuthFailures = 0;

  /** Timestamp (ms) before which the refresh timer must not try again. */
  private nextRefreshAllowedAt = 0;

  /**
   * Prevents overlapping connection status checks: while a credential plugin
   * waits for an interactive login, no other caller must start another attempt.
   */
  private isRefreshing = false;

  /**
   * Counts the disconnects. A refresh of the accessibility that started before
   * the latest one belongs to a connection that has ended: its requests fail as
   * the proxy stops, and its results would refill the state the disconnect
   * cleared.
   */
  private disconnects = 0;

  constructor(
    private readonly dependencies: Dependencies,
    private readonly cluster: Cluster,
  ) {}

  private shouldAttemptAutoRefresh(): boolean {
    if (this.consecutiveAuthFailures >= maxAutoAuthRetries) {
      return false;
    }

    return this.consecutiveAuthFailures === 0 || Date.now() >= this.nextRefreshAllowedAt;
  }

  /**
   * Called after broadcasting an authentication failure of the status check:
   * schedules the next automatic attempt, or pauses them at the last retry.
   */
  private onAuthFailure(): void {
    this.consecutiveAuthFailures++;

    const backoffMs =
      authBackoffIntervalsMs[Math.min(this.consecutiveAuthFailures - 1, authBackoffIntervalsMs.length - 1)];

    this.nextRefreshAllowedAt = Date.now() + backoffMs;

    if (this.consecutiveAuthFailures >= maxAutoAuthRetries) {
      this.dependencies.logger.warn(
        `[CLUSTER]: authentication failed ${this.consecutiveAuthFailures} times for "${this.cluster.contextName.get()}", pausing automatic refresh until reconnect`,
      );
      this.dependencies.broadcastConnectionUpdate({
        level: "error",
        message: `Authentication failed ${this.consecutiveAuthFailures} times, automatic reconnection paused: reconnect to try again`,
      });
    } else {
      this.dependencies.logger.warn(
        `[CLUSTER]: authentication failure #${this.consecutiveAuthFailures} for "${this.cluster.contextName.get()}", next automatic attempt in ${backoffMs / 1000}s`,
      );
    }
  }

  private onAuthSuccess(): void {
    if (this.consecutiveAuthFailures > 0) {
      this.dependencies.logger.info(
        `[CLUSTER]: authentication succeeded after ${this.consecutiveAuthFailures} consecutive failure(s)`,
        this.cluster.getMeta(),
      );
    }

    this.resetAuthFailureTracking();
  }

  /** Called on reconnect and disconnect, so that a manual action always gets a fresh attempt. */
  private resetAuthFailureTracking(): void {
    this.consecutiveAuthFailures = 0;
    this.nextRefreshAllowedAt = 0;
    this.dependencies.azurePrometheusTokenProvider.clearCluster(this.cluster.id);
  }

  /**
   * Whether the user of this cluster authenticates through an exec credential
   * plugin. A timeout of the status check on such a cluster most likely means
   * the plugin is waiting for an interactive login, so it counts as an
   * authentication failure for the backoff instead of a network problem.
   */
  private async usesExecCredentialPlugin(): Promise<boolean> {
    try {
      const kubeConfig = await this.dependencies.loadKubeconfig();
      const context = kubeConfig.getContextObject(this.cluster.contextName.get());
      const user = context ? kubeConfig.getUser(context.user) : null;

      return Boolean(user?.exec);
    } catch (error) {
      this.dependencies.logger.warn(
        `[CLUSTER]: failed to read the kubeconfig user of "${this.cluster.contextName.get()}"`,
        error,
      );

      return false;
    }
  }

  private async onConnectionTimeout(): Promise<ClusterStatus> {
    if (await this.usesExecCredentialPlugin()) {
      this.dependencies.broadcastConnectionUpdate({
        level: "error",
        message: "Connection timed out, the credential plugin may be waiting for an interactive login",
      });
      this.onAuthFailure();
    } else {
      this.dependencies.broadcastConnectionUpdate({
        level: "error",
        message: "Connection timed out",
      });
    }

    return ClusterStatus.Offline;
  }

  private bindEvents() {
    this.dependencies.logger.info(`[CLUSTER]: bind events`, this.cluster.getMeta());
    const refreshTimer = setInterval(() => {
      if (!this.cluster.disconnected.get() && this.shouldAttemptAutoRefresh()) {
        this.refresh();
      }
    }, 30_000); // every 30s
    const refreshMetadataTimer = setInterval(() => {
      if (this.cluster.available.get()) {
        this.refreshAccessibilityAndMetadata();
      }
    }, 900000); // every 15 minutes

    this.eventsDisposer.push(
      reaction(
        () => this.cluster.prometheusPreferences.get(),
        (preferences) => {
          this.dependencies.azurePrometheusTokenProvider.clearCluster(this.cluster.id);
          this.dependencies.prometheusHandler.setupPrometheus(preferences);
        },
        { equals: compareStructural },
      ),
      () => clearInterval(refreshTimer),
      () => clearInterval(refreshMetadataTimer),
      reaction(
        () => this.cluster.preferences.defaultNamespace,
        () => this.recreateProxyKubeconfig(),
      ),
    );
  }

  protected async recreateProxyKubeconfig() {
    this.dependencies.logger.info("[CLUSTER]: Recreating proxy kubeconfig");

    try {
      await this.dependencies.removeProxyKubeconfig();
      await this.dependencies.loadProxyKubeconfig();
    } catch (error) {
      this.dependencies.logger.error(`[CLUSTER]: failed to recreate proxy kubeconfig`, error);
    }
  }

  /**
   * @param force force activation
   */
  activate(force = false): Promise<void> {
    if (this.activated && !force) {
      return Promise.resolve();
    }

    const inFlight = this.activation;

    if (inFlight && !force) {
      return inFlight;
    }

    // A forced activation starts only once the one in flight has settled: its
    // reconnect would otherwise restart the proxy the other one waits for.
    const activation = (async () => {
      await inFlight?.catch(() => {});
      await this.runActivation();
    })();
    const clear = () => {
      if (this.activation === activation) {
        this.activation = undefined;
      }
    };

    this.activation = activation;
    activation.then(clear, clear);

    return activation;
  }

  private async runActivation() {
    this.dependencies.logger.info(`[CLUSTER]: activate`, this.cluster.getMeta());

    if (!this.eventsDisposer.length) {
      this.bindEvents();
    }

    if (this.cluster.disconnected.get() || !this.cluster.accessible.get()) {
      try {
        this.dependencies.broadcastConnectionUpdate({
          level: "info",
          message: "Starting connection ...",
        });
        await this.reconnect();
      } catch (error) {
        this.dependencies.broadcastConnectionUpdate({
          level: "error",
          message: `Failed to start connection: ${error}`,
        });

        return;
      }
    }

    try {
      this.dependencies.broadcastConnectionUpdate({
        level: "info",
        message: "Refreshing connection status ...",
      });
      await this.refreshConnectionStatus();
    } catch (error) {
      this.dependencies.broadcastConnectionUpdate({
        level: "error",
        message: `Failed to connection status: ${error}`,
      });

      return;
    }

    if (this.cluster.accessible.get()) {
      try {
        this.dependencies.broadcastConnectionUpdate({
          level: "info",
          message: "Refreshing cluster accessibility ...",
        });
        await this.refreshAccessibility();
      } catch (error) {
        this.dependencies.broadcastConnectionUpdate({
          level: "error",
          message: `Failed to refresh accessibility: ${error}`,
        });

        return;
      }
      this.dependencies.broadcastConnectionUpdate({
        level: "info",
        message: "Connected, waiting for view to load ...",
      });

      for (const work of this.dependencies.afterActivation()) {
        work.run(this.cluster).catch((error) => {
          this.dependencies.logger.warn(
            `[CLUSTER]: ${work.id} failed after the activation: ${error}`,
            this.cluster.getMeta(),
          );
        });
      }
    }

    this.activated = true;
  }

  async reconnect() {
    this.dependencies.logger.info(`[CLUSTER]: reconnect`, this.cluster.getMeta());
    this.resetAuthFailureTracking();
    await this.dependencies.freelensK8sProxyManager?.restart();

    runInAction(() => {
      this.cluster.disconnected.set(false);
    });
  }

  disconnect() {
    if (this.cluster.disconnected.get()) {
      // A request through freelens-proxy and a user of the proxy kubeconfig
      // start the proxy whether the cluster is connected or not, so a
      // disconnected cluster can still hold a running one.
      this.dependencies.freelensK8sProxyManager?.stop();

      return this.dependencies.logger.debug("[CLUSTER]: already disconnected", { id: this.cluster.id });
    }

    this.resetAuthFailureTracking();

    runInAction(() => {
      this.dependencies.logger.info(`[CLUSTER]: disconnecting`, { id: this.cluster.id });
      this.eventsDisposer();
      this.dependencies.freelensK8sProxyManager?.stop();
      this.cluster.disconnected.set(true);
      this.cluster.online.set(false);
      this.cluster.accessible.set(false);
      this.cluster.ready.set(false);
      this.activated = false;
      this.disconnects += 1;
      this.cluster.allowedNamespaces.clear();
      this.dependencies.logger.info(`[CLUSTER]: disconnected`, { id: this.cluster.id });
    });
  }

  async refresh() {
    this.dependencies.logger.info(`[CLUSTER]: refresh`, this.cluster.getMeta());
    await this.refreshConnectionStatus();
  }

  async refreshAccessibilityAndMetadata() {
    // The access reviews go through the proxy, which answers 503 once the
    // cluster is disconnected. The renderer asks for a refresh when its CRD
    // list changes, which happens as the watches end on a disconnect.
    if (this.cluster.disconnected.get()) {
      return;
    }

    await this.refreshAccessibility();

    if (this.cluster.disconnected.get()) {
      return;
    }

    await this.refreshMetadata();
  }

  async refreshMetadata() {
    this.dependencies.logger.info(`[CLUSTER]: refreshMetadata`, this.cluster.getMeta());
    const metadata = await this.dependencies.detectClusterMetadata(this.cluster);

    runInAction(() => {
      replaceObservableObject(this.cluster.metadata, metadata);
    });
  }

  private async refreshAccessibility(): Promise<void> {
    this.dependencies.logger.info(`[CLUSTER]: refreshAccessibility`, this.cluster.getMeta());
    const disconnects = this.disconnects;
    const isCanceled = () => this.disconnects !== disconnects;
    const cancel = () => {
      this.dependencies.logger.debug(
        `[CLUSTER]: dropped the refresh of a disconnected cluster`,
        this.cluster.getMeta(),
      );
    };
    const proxyConfig = await this.dependencies.loadProxyKubeconfig();
    const api = this.dependencies.createAuthorizationApi(proxyConfig);
    const canI = this.dependencies.createCanI(api, { isCanceled });
    const requestNamespaceListPermissions: RequestNamespaceListPermissions = this.cluster.preferences
      .skipNamespaceAuthorizationCheck
      ? async () => () => true
      : this.dependencies.createRequestNamespaceListPermissions(api, { isCanceled });

    const isAdmin = await canI({
      namespace: "kube-system",
      resource: "*",
      verb: "create",
    });
    const isGlobalWatchEnabled = await canI({
      verb: "watch",
      resource: "*",
    });

    if (isCanceled()) {
      return cancel();
    }

    const allowedNamespaces = await this.requestAllowedNamespaces(proxyConfig);

    if (isCanceled()) {
      return cancel();
    }

    const knownResources = await (async () => {
      const result = await this.dependencies.requestApiResources(this.cluster, { isCanceled });

      if (result.callWasSuccessful || isCanceled()) {
        return result.callWasSuccessful ? result.response : [];
      }

      if (this.cluster.knownResources.length > 0) {
        this.dependencies.logger.warn(`[CLUSTER]: failed to list KUBE resources, sticking with previous list`);

        return this.cluster.knownResources;
      }

      this.dependencies.logger.warn(
        `[CLUSTER]: failed to list KUBE resources for the first time, blocking connection to cluster...`,
      );
      this.dependencies.broadcastConnectionUpdate({
        level: "error",
        message: "Failed to list kube API resources, please reconnect...",
      });

      return [];
    })();

    if (isCanceled()) {
      return cancel();
    }

    // The namespaces not reviewed yet when the cluster disconnects are not
    // reviewed at all.
    const resourcesToShow = await this.getResourcesToShow(allowedNamespaces, knownResources, async (namespace) =>
      isCanceled() ? () => false : requestNamespaceListPermissions(namespace),
    );

    if (isCanceled()) {
      return cancel();
    }

    runInAction(() => {
      this.cluster.isAdmin.set(isAdmin);
      this.cluster.isGlobalWatchEnabled.set(isGlobalWatchEnabled);
      this.cluster.allowedNamespaces.replace(allowedNamespaces);
      this.cluster.knownResources.replace(knownResources);
      this.cluster.resourcesToShow.replace(resourcesToShow);
      this.cluster.ready.set(this.cluster.knownResources.length > 0);
    });

    this.dependencies.logger.debug(`[CLUSTER]: refreshed accessibility data`, this.cluster.getState());
  }

  async refreshConnectionStatus() {
    // activate(), the refresh timer and the network events all end up here: a
    // check still waiting for a credential plugin must not be doubled.
    if (this.isRefreshing) {
      this.dependencies.logger.debug(
        `[CLUSTER]: skipping refresh, previous refresh still in progress`,
        this.cluster.getMeta(),
      );

      return;
    }

    this.isRefreshing = true;

    try {
      const connectionStatus = await this.getConnectionStatus();

      runInAction(() => {
        this.cluster.online.set(connectionStatus > ClusterStatus.Offline);
        this.cluster.accessible.set(connectionStatus == ClusterStatus.AccessGranted);
      });
    } finally {
      this.isRefreshing = false;
    }
  }

  protected async getConnectionStatus(): Promise<ClusterStatus> {
    try {
      const versionData = await this.dependencies.clusterVersionDetector.detect(this.cluster);

      runInAction(() => {
        this.cluster.metadata.version = versionData.value;
        this.cluster.metadata[ClusterMetadataKey.LAST_SEEN] = new Date().toJSON();
      });

      this.onAuthSuccess();

      return ClusterStatus.AccessGranted;
    } catch (error) {
      this.dependencies.logger.error(`[CLUSTER]: Failed to connect to "${this.cluster.contextName.get()}": ${error}`);

      if (isRequestError(error)) {
        if (error.statusCode) {
          if (error.statusCode >= 400 && error.statusCode < 500) {
            this.dependencies.broadcastConnectionUpdate({
              level: "error",
              message: "Invalid credentials",
            });
            this.onAuthFailure();

            return ClusterStatus.AccessDenied;
          }

          const message = String(error.error || error.message) || String(error);

          if (isCredentialPluginError(message)) {
            this.dependencies.broadcastConnectionUpdate({
              level: "error",
              message: `Failed to fetch credentials: ${message}`,
            });
            this.onAuthFailure();

            return ClusterStatus.AccessDenied;
          }

          this.dependencies.broadcastConnectionUpdate({
            level: "error",
            message,
          });

          return ClusterStatus.Offline;
        }

        if (error.failed === true) {
          if (error.timedOut === true) {
            return this.onConnectionTimeout();
          }

          this.dependencies.broadcastConnectionUpdate({
            level: "error",
            message: "Failed to fetch credentials",
          });
          this.onAuthFailure();

          return ClusterStatus.AccessDenied;
        }

        if (isTimeoutError(error)) {
          return this.onConnectionTimeout();
        }

        const message = String(error.error || error.message) || String(error);

        this.dependencies.broadcastConnectionUpdate({
          level: "error",
          message,
        });
      } else if (error instanceof Error || typeof error === "string") {
        if (isTimeoutError(error)) {
          return this.onConnectionTimeout();
        }

        this.dependencies.broadcastConnectionUpdate({
          level: "error",
          message: `${error}`,
        });
      } else {
        this.dependencies.broadcastConnectionUpdate({
          level: "error",
          message: "Unknown error has occurred",
        });
      }

      return ClusterStatus.Offline;
    }
  }

  protected async requestAllowedNamespaces(proxyConfig: KubeConfig) {
    if (this.cluster.accessibleNamespaces.length) {
      return this.cluster.accessibleNamespaces;
    }

    try {
      const api = this.dependencies.createCoreApi(proxyConfig);
      const listNamespaces = this.dependencies.createListNamespaces(api);

      return await listNamespaces();
    } catch (error) {
      const ctx = proxyConfig.getContextObject(this.cluster.contextName.get());
      const namespaceList = [ctx?.namespace].filter(isDefined);

      if (namespaceList.length === 0 && error instanceof ApiException && error.code === 403) {
        const { body } = error;

        this.dependencies.logger.info("[CLUSTER]: listing namespaces is forbidden, broadcasting", {
          clusterId: this.cluster.id,
          error: body,
        });
        this.dependencies.broadcastMessage(clusterListNamespaceForbiddenChannel, this.cluster.id);
      }

      return namespaceList;
    }
  }

  protected async getResourcesToShow(
    allowedNamespaces: string[],
    knownResources: KubeApiResource[],
    req: RequestNamespaceListPermissions,
  ) {
    if (!allowedNamespaces.length) {
      return [];
    }

    const requestNamespaceListPermissions = limitAsync(req, 5);
    const namespaceListPermissions = allowedNamespaces.map(requestNamespaceListPermissions);
    const canListResources = await Promise.all(namespaceListPermissions);

    return knownResources.filter((resource) => canListResources.some((fn) => fn(resource))).map(formatKubeApiResource);
  }
}

const clusterConnectionInjectable = getInjectable({
  id: "cluster-connection",
  instantiate: (di, cluster) =>
    new ClusterConnection(
      {
        clusterVersionDetector: di.inject(clusterVersionDetectorInjectable),
        freelensK8sProxyManager: di.inject(freelensK8sProxyManagerInjectable, cluster),
        logger: di.inject(loggerInjectionToken),
        prometheusHandler: di.inject(prometheusHandlerInjectable, cluster),
        azurePrometheusTokenProvider: di.inject(azurePrometheusTokenProviderInjectable),
        broadcastConnectionUpdate: di.inject(broadcastConnectionUpdateInjectable, cluster),
        broadcastMessage: di.inject(broadcastMessageInjectable),
        createListNamespaces: di.inject(createListNamespacesInjectable),
        detectClusterMetadata: di.inject(detectClusterMetadataInjectable),
        loadProxyKubeconfig: di.inject(loadProxyKubeconfigInjectable, cluster),
        loadKubeconfig: di.inject(loadKubeconfigInjectable, cluster),
        afterActivation: () => di.injectMany(afterClusterActivationInjectionToken),
        removeProxyKubeconfig: di.inject(removeProxyKubeconfigInjectable, cluster),
        requestApiResources: di.inject(requestApiResourcesInjectable),
        createAuthorizationApi: di.inject(createAuthorizationApiInjectable),
        createCoreApi: di.inject(createCoreApiInjectable),
        createCanI: di.inject(createCanIInjectable),
        createRequestNamespaceListPermissions: di.inject(createRequestNamespaceListPermissionsInjectable),
      },
      cluster,
    ),
  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, cluster: Cluster) => cluster.id,
  }),
});

export default clusterConnectionInjectable;
