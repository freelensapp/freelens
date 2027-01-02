/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  createPrometheusServiceLookup,
  getPrometheusNamespaces,
  mimirFilterLabelOpt,
  mimirFilterValueOpt,
} from "@freelensapp/prometheus";
import { CoreV1Api } from "@kubernetes/client-node";
import {
  getAppliedMimirClusterFilter,
  getAppliedPrometheusSettings,
  getPrometheusServiceSource,
} from "../../../common/cluster/prometheus-service-source";
import { createSharedLookup } from "./shared-lookup";

import type { Logger } from "@freelensapp/logger";
import type {
  PrometheusProvider,
  PrometheusService,
  PrometheusServiceInfo,
  PrometheusServiceLookup,
} from "@freelensapp/prometheus";

import type { IComputedValue } from "mobx";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPrometheusPreferences } from "../../../common/cluster-types";
import type { GetPrometheusProviderByKind } from "../../prometheus/get-by-kind.injectable";
import type { RequestPrometheus } from "../../request-prometheus.injectable";
import type { LoadProxyKubeconfig } from "../load-proxy-kubeconfig.injectable";

/**
 * How long a request of metrics waits for a lookup of the options of its queries. They are sent without the options
 * after that.
 */
export const queryOptsLookupTimeoutMs = 10_000;

/**
 * How long no lookup is sent after one that failed. The views refresh their metrics every minute, so with a shorter
 * time a lookup that always runs into its timeout would slow down each refresh.
 */
export const queryOptsLookupRetryMs = 5 * 60_000;

/**
 * How long the description of the service at the address set by the user is kept, so that a change of the service, as
 * of its annotations, is noticed.
 */
export const addressDescriptionKeptMs = 60_000;

export interface PrometheusDetails {
  prometheusPath: string;
  provider: PrometheusProvider;
  /**
   * The path prefix the provider found with the service, for when no prefix of the settings of the cluster applies.
   */
  prefix?: string;
  /**
   * The options the provider found with the service, to add to the options of every query.
   */
  queryOpts?: Record<string, string>;
}

/**
 * No provider found its service in the namespaces to search.
 */
export class PrometheusServiceNotFoundError extends Error {
  readonly namespaces: readonly string[];
  /**
   * The namespaces whose services the user may not list.
   */
  readonly forbiddenNamespaces: ReadonlySet<string>;
  /**
   * Why the services could not be listed, when that failed for another reason than a permission.
   */
  readonly listingFailure: Error | undefined;

  constructor(lookup: PrometheusServiceLookup, errors: unknown[]) {
    super("No Prometheus service found", { cause: errors });
    this.namespaces = lookup.namespaces;
    this.forbiddenNamespaces = lookup.forbiddenNamespaces;
    this.listingFailure = lookup.listingFailure;
  }
}

interface PrometheusServicePreferences {
  namespace: string;
  service: string;
  port: number;
  prefix: string;
  https?: boolean;
}

interface Dependencies {
  readonly prometheusProviders: IComputedValue<PrometheusProvider[]>;
  readonly logger: Logger;
  getPrometheusProviderByKind: GetPrometheusProviderByKind;
  loadProxyKubeconfig: LoadProxyKubeconfig;
  requestPrometheus: RequestPrometheus;
  /**
   * Whether the preferences of the application allow to guess the provider of a cluster without a chosen one.
   */
  isAutoDetectionEnabled: () => boolean;
}

export interface ClusterPrometheusHandler {
  setupPrometheus(preferences?: ClusterPrometheusPreferences): void;
  getPrometheusDetails(): Promise<PrometheusDetails>;
}

// Build the Kubernetes service-proxy path. If HTTPS is requested, use the
// "https:" prefix before the service name per K8s API conventions.
const ensurePrometheusPath = (service: PrometheusService, useHttps?: boolean) =>
  `${service.namespace}/services/${useHttps ? "https:" : ""}${service.service}:${service.port}`;

/**
 * Auto Detect takes the first provider that found a service, so the fallback providers go last. The sort is stable:
 * the other providers keep the order of their registration.
 */
export const sortForAutoDetection = (providers: PrometheusProvider[]): PrometheusProvider[] =>
  providers.toSorted((left, right) => Number(Boolean(left.isFallback)) - Number(Boolean(right.isFallback)));

export const createClusterPrometheusHandler = (...args: [Dependencies, Cluster]): ClusterPrometheusHandler => {
  const [deps, cluster] = args;
  const {
    getPrometheusProviderByKind,
    isAutoDetectionEnabled,
    loadProxyKubeconfig,
    logger,
    prometheusProviders,
    requestPrometheus,
  } = deps;

  let prometheusProvider: string | undefined = undefined;
  let prometheus: PrometheusServicePreferences | undefined = undefined;

  const logFailedLookup = (error: unknown) =>
    logger.warn(
      `[CONTEXT-HANDLER]: failed to look up the options of the metrics queries for clusterId=${cluster.id}: ${error}`,
    );
  const lookupAddressDescription = createSharedLookup<PrometheusServiceInfo>({
    timeoutMs: queryOptsLookupTimeoutMs,
    keptMs: addressDescriptionKeptMs,
    retryMs: queryOptsLookupRetryMs,
    onFailure: logFailedLookup,
  });
  const lookupQueryOpts = createSharedLookup<Record<string, string>>({
    timeoutMs: queryOptsLookupTimeoutMs,
    keptMs: Number.POSITIVE_INFINITY,
    retryMs: queryOptsLookupRetryMs,
    onFailure: logFailedLookup,
  });

  const setupPrometheus: ClusterPrometheusHandler["setupPrometheus"] = (preferences = {}) => {
    prometheusProvider = preferences.prometheusProvider?.type;
    prometheus = getAppliedPrometheusSettings(preferences);
  };

  const ensurePrometheusProvider = (service: PrometheusService) => {
    if (!prometheusProvider) {
      logger.info(`[CONTEXT-HANDLER]: using ${service.kind} as prometheus provider for clusterId=${cluster.id}`);
      prometheusProvider = service.kind;
    }

    return getPrometheusProviderByKind(prometheusProvider);
  };

  const listPotentialProviders = () => {
    if (prometheusProvider) {
      const provider = getPrometheusProviderByKind(prometheusProvider);

      if (provider) {
        return [provider];
      }
    }

    return sortForAutoDetection(prometheusProviders.get());
  };

  /**
   * Adds to the address that the user set what its provider finds out about the service there. The address is used as
   * it is when that fails.
   */
  const describeAddress = async (address: PrometheusService): Promise<PrometheusService> => {
    const provider = getPrometheusProviderByKind(address.kind);

    if (!provider?.describeService || !address.namespace || !address.service) {
      return address;
    }

    const { kind, namespace, service } = address;
    const description = await lookupAddressDescription(JSON.stringify([kind, namespace, service]), async () => {
      const proxyConfig = await loadProxyKubeconfig();

      return provider.describeService!(proxyConfig.makeApiClient(CoreV1Api), address);
    });

    return { ...address, queryOpts: description?.queryOpts, findQueryOpts: description?.findQueryOpts };
  };

  const getQueryOpts = async (service: PrometheusService, prometheusPath: string) => {
    const { findQueryOpts, kind, prefix, queryOpts } = service;

    if (queryOpts || !findQueryOpts) {
      return queryOpts;
    }

    const settings = getAppliedPrometheusSettings(cluster.preferences);
    // With the settings that the request depends on, so that a change of them does not wait for the next retry.
    const key = JSON.stringify([kind, prometheusPath, prefix, settings, cluster.preferences.prometheusRequestMethod]);

    return lookupQueryOpts(key, (signal) =>
      findQueryOpts((query) =>
        requestPrometheus(cluster, prometheusPath, {
          endpoint: "query",
          params: new URLSearchParams({ query }),
          prefix,
          timeout: queryOptsLookupTimeoutMs,
          signal,
        }),
      ),
    );
  };

  const getMimirFilterOpts = (): Record<string, string> | undefined => {
    const filter = getAppliedMimirClusterFilter(cluster.preferences);

    return filter && { [mimirFilterLabelOpt]: filter.label, [mimirFilterValueOpt]: filter.value };
  };

  const getPrometheusService = async (): Promise<PrometheusService> => {
    setupPrometheus(cluster.preferences);

    if (prometheus && prometheusProvider) {
      return describeAddress({
        kind: prometheusProvider,
        namespace: prometheus.namespace,
        service: prometheus.service,
        port: prometheus.port,
      });
    }

    if (getPrometheusServiceSource(cluster.preferences, isAutoDetectionEnabled()) === "none") {
      throw new Error("Auto-detection of Prometheus is turned off in the preferences");
    }

    const providers = listPotentialProviders();
    const namespaces = getPrometheusNamespaces(cluster.preferences.prometheusNamespaces);
    const proxyConfig = await loadProxyKubeconfig();
    const lookup = createPrometheusServiceLookup(proxyConfig.makeApiClient(CoreV1Api), namespaces);
    const potentialServices = await Promise.allSettled(
      providers.map((provider) => provider.getPrometheusService(lookup)),
    );
    const errors: unknown[] = [];

    for (const res of potentialServices) {
      switch (res.status) {
        case "rejected":
          errors.push(res.reason);
          break;

        case "fulfilled":
          if (res.value) {
            return res.value;
          }
      }
    }

    throw new PrometheusServiceNotFoundError(lookup, errors);
  };

  const getPrometheusDetails: ClusterPrometheusHandler["getPrometheusDetails"] = async () => {
    const service = await getPrometheusService();
    const prometheusPath = ensurePrometheusPath(service, prometheus?.https);
    const provider = ensurePrometheusProvider(service);

    return {
      prometheusPath,
      provider,
      prefix: service.prefix,
      queryOpts: getMimirFilterOpts() ?? (await getQueryOpts(service, prometheusPath)),
    };
  };

  setupPrometheus(cluster.preferences);

  return {
    setupPrometheus,
    getPrometheusDetails,
  };
};
