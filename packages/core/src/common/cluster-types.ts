/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import Joi from "joi";

import type { KubeApiResource } from "./rbac";

/**
 * JSON serializable metadata type
 */
export type ClusterMetadata = Record<string, string | number | boolean | object>;

/**
 * Metadata for cluster's prometheus settings
 */
export interface ClusterPrometheusMetadata {
  success?: boolean;
  provider?: string;
  autoDetected?: boolean;
}

/**
 * A ClusterId is an opaque string
 */
export type ClusterId = string;

/**
 * The fields that are used for updating a cluster instance
 */
export type UpdateClusterModel = Omit<ClusterModel, "id">;

/**
 * A type validator for `UpdateClusterModel` so that only expected types are present
 */
export const updateClusterModelChecker = Joi.object<UpdateClusterModel>({
  kubeConfigPath: Joi.string().required().min(1),
  contextName: Joi.string().required().min(1),
  preferences: Joi.object(),
  metadata: Joi.object(),
  accessibleNamespaces: Joi.array().items(Joi.string()),
  labels: Joi.object().pattern(Joi.string(), Joi.string()),
});

/**
 * A type validator for just the `id` fields of `ClusterModel`. The rest is
 * covered by `updateClusterModelChecker`
 */
export const clusterModelIdChecker = Joi.object<Pick<ClusterModel, "id">>({
  id: Joi.string().required().min(1),
});

/**
 * The model for passing cluster data around, including to disk
 */
export interface ClusterModel {
  /** Unique id for a cluster */
  id: ClusterId;

  /** Path to cluster kubeconfig */
  kubeConfigPath: string;

  /** User context in kubeconfig  */
  contextName: string;

  /** Preferences */
  preferences?: ClusterPreferences;

  /** Metadata */
  metadata?: ClusterMetadata;

  /** List of accessible namespaces */
  accessibleNamespaces?: string[];

  /**
   * Labels for the catalog entity
   */
  labels?: Partial<Record<string, string>>;
}

/**
 * This data is retreived from the kubeconfig file before calling the cluster constructor.
 *
 * That is done to remove the external dependency on the construction of Cluster instances.
 */
export interface ClusterConfigData {
  clusterServerUrl: string;
}

/**
 * The complete set of cluster settings or preferences
 */
export interface ClusterPreferences extends ClusterPrometheusPreferences {
  terminalCWD?: string;
  clusterName?: string;
  iconOrder?: number;
  /**
   * The <img> src for the cluster. If set to `null` that means that it was
   * cleared by preferences.
   */
  icon?: string | null;
  iconShortName?: string | null;
  /**
   * The accent color of the cluster, a hex color, which overrides the accent color of the
   * preferences in both theme types while the cluster is shown. Unset keeps the accent of the
   * preferences.
   */
  accentColor?: string;
  httpsProxy?: string;
  hiddenMetrics?: string[];
  /**
   * Whether to fetch the metrics of this cluster, from Prometheus and from Metrics Server. Wins over the "Fetch metrics"
   * preference, which applies while it is unset.
   */
  fetchMetrics?: boolean;
  nodeShellImage?: string;
  nodeShellWindowsImage?: string;
  imagePullSecret?: string;
  debugContainerImage?: string;
  defaultNamespace?: string;
  skipNamespaceAuthorizationCheck?: boolean;
  /**
   * The kubectl to run for this cluster. Wins over the "Path to kubectl
   * binary" preference and the kubectl matched to the cluster's version, and
   * nothing is downloaded for the cluster while it is set.
   */
  kubectlPath?: string;
  /** The helm to run for this cluster. Wins over the "Path to helm binary" preference. */
  helmPath?: string;
}

/**
 * How to log in to the external URL of a Prometheus. The token or the password is not here, because the settings are
 * stored in clear text: main keeps it encrypted.
 */
export type ExternalPrometheusAuth = { type: "bearer" } | { type: "basic"; username: string };

/**
 * A cluster's prometheus settings (a subset of cluster settings)
 */
export interface ClusterPrometheusPreferences {
  /** HTTP method for Prometheus query_range requests; defaults to POST */
  prometheusRequestMethod?: "GET" | "POST";
  prometheus?: {
    namespace: string;
    service: string;
    port: number;
    prefix: string;
    /** When true, add "https:" prefix to service proxy path */
    https?: boolean;
    /** Direct URL to Prometheus, bypasses K8s service proxy (e.g. for OpenShift) */
    directUrl?: string;
    /**
     * The bearer token for `directUrl` in clear text, as earlier versions stored it. Main moves it to its encrypted
     * storage, so it is here only when that failed, as on a system without a secret store. No new one is stored here.
     */
    bearerToken?: string;
    /**
     * The URL of a Prometheus API outside the cluster, for every provider but OpenShift, which has `directUrl`. It wins
     * over the address of the service.
     */
    externalUrl?: string;
    externalAuth?: ExternalPrometheusAuth;
  };
  prometheusProvider?: {
    type: string;
  };
  /**
   * The namespaces where Freelens looks for the Prometheus service, in this order, when the user did not set its
   * address. Stored only when the user changed the list; otherwise the default list is searched.
   */
  prometheusNamespaces?: string[];
  /**
   * The tenant whose metrics are read when the provider is Mimir, or several separated by `|`. It is not a part of
   * `prometheus`, as it applies to a service that Freelens looks up as well.
   */
  mimirTenant?: string;
  /** The label that the queries to Mimir filter on, for when it holds the metrics of several clusters. */
  mimirClusterFilter?: { label: string; value: string };
  filesystemMountpoints?: string;
}

/**
 * The options for the status of connection attempts to a cluster
 */
export enum ClusterStatus {
  AccessGranted = 2,
  AccessDenied = 1,
  Offline = 0,
}

/**
 * The message format for the "cluster:<cluster-id>:connection-update" channels
 */
export interface KubeAuthUpdate {
  message: string;
  level: "info" | "warning" | "error";
}

/**
 * The OpenLens known static metadata keys
 */
export enum ClusterMetadataKey {
  VERSION = "version",
  CLUSTER_ID = "id",
  DISTRIBUTION = "distribution",
  NODES_COUNT = "nodes",
  LAST_SEEN = "lastSeen",
  PROMETHEUS = "prometheus",
}

/**
 * A shorthand enum for resource types that have metrics attached to them via OpenLens metrics stack
 */
export enum ClusterMetricsResourceType {
  Cluster = "Cluster",
  Node = "Node",
  Pod = "Pod",
  Deployment = "Deployment",
  StatefulSet = "StatefulSet",
  Container = "Container",
  Ingress = "Ingress",
  VolumeClaim = "PersistentVolumeClaim",
  ReplicaSet = "ReplicaSet",
  DaemonSet = "DaemonSet",
  Job = "Job",
  Namespace = "Namespace",
}

/**
 * The default filesystem mountpoints for metrics
 */
export const initialFilesystemMountpoints = "/|/local";

/**
 * The default node shell image
 */
export const initialNodeShellImage = "docker.io/library/alpine";

/**
 * The default node shell image for Windows
 */
export const initialNodeShellWindowsImage = "mcr.microsoft.com/powershell";

/**
 * The default image of a debug container
 */
export const initialDebugContainerImage = "docker.io/library/alpine";

/**
 * The data representing a cluster's state, for passing between main and renderer
 */
export interface ClusterState {
  online: boolean;
  disconnected: boolean;
  accessible: boolean;
  ready: boolean;
  isAdmin: boolean;
  allowedNamespaces: string[];
  resourcesToShow: string[];
  knownResources: KubeApiResource[];
  isGlobalWatchEnabled: boolean;
}
