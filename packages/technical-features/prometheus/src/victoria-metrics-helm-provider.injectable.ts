/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { getHelmLikeQueryFor } from "./helm-provider.injectable";
import { getOperatorLikeQueryFor } from "./operator-provider.injectable";
import { createPrometheusProvider, prometheusProviderInjectionToken } from "./provider";
import { findVictoriaMetricsService, victoriaMetricsHelmProviderKind } from "./victoria-metrics";

const rateAccuracy = "5m";
const getHelmLikeQuery = getHelmLikeQueryFor({ rateAccuracy });
const getOperatorLikeQuery = getOperatorLikeQueryFor({ rateAccuracy });

const targetLabels = ["namespace", "pod", "container", "node"];
const ownLabels = targetLabels.map((label) => `"exported_${label}", "${label}"`).join(", ");

/**
 * The series of these exporters are about other objects, which they name in their labels.
 */
const exporterSeries = /(rate\()?\b((?:kube|nginx_ingress_controller)_\w+)\{([^}]*)\}(\[\w+\]\))?/g;

/**
 * The scrape configuration of the Prometheus chart honors the labels of the series, the ones of these charts do not:
 * the node that a series of kube-state-metrics is about is in `exported_node`, and `node` is the one that
 * kube-state-metrics runs on. This gives the labels their name back before it filters on them, and changes nothing in
 * the series of a configuration that does honor them.
 */
const withOwnLabels = (query: string) =>
  query.replace(exporterSeries, (_series, rate = "", metric: string, matchers: string, range = "") => {
    const others: string[] = [];
    const filters: [label: string, regexp: string][] = [];

    for (const matcher of matchers.split(",")) {
      const [, label, regexp] = /^(\w+)=~?(".*")$/.exec(matcher) ?? [];

      if (targetLabels.includes(label)) {
        filters.push([label, regexp]);
      } else {
        others.push(matcher);
      }
    }

    return filters.reduce(
      (series, [label, regexp]) => `label_match(${series}, "${label}", ${regexp})`,
      `label_move(${rate}${metric}{${others.join(",")}}${range}, ${ownLabels})`,
    );
  });

/**
 * The scrape configuration of these charts names the node of a node-exporter in `node`. Another scraper that writes to
 * their storage may name the pod of the node-exporter instead, as Grafana Alloy does with its chart `k8s-monitoring`,
 * and the queries of the Prometheus Operator find the node from that pod. After `or` they only add the nodes that the
 * first query does not find. For the cluster it is `or on ()`, which takes them only when the first query finds nothing:
 * that one groups the memory by `component`, a label that `k8s-monitoring` sets, so a plain `or` would give it twice.
 */
const nodeExporterQueries: Partial<Record<string, string[]>> = {
  cluster: ["memoryUsage", "cpuUsage"],
  nodes: ["memoryUsage", "cpuUsage", "fsSize", "fsUsage"],
};

/**
 * VictoriaMetrics from the charts that do without the operator, `victoria-metrics-single` and
 * `victoria-metrics-cluster`. What scrapes the cluster is the first one, or the chart `victoria-metrics-agent`.
 */
const victoriaMetricsHelmProviderInjectable = getInjectable({
  id: "victoria-metrics-helm-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: victoriaMetricsHelmProviderKind,
      name: "VictoriaMetrics Helm",
      isConfigurable: true,
      // These charts install a storage, often one that other scrapers write to, so everything else goes first.
      isFallback: true,
      getService: (lookup) =>
        findVictoriaMetricsService(lookup, {
          isSingleNode: (labels) => labels["app.kubernetes.io/name"] === "victoria-metrics-single",
          // The services of a cluster share the name label. Older versions of the chart have the component in `app`.
          isVmselect: (labels) =>
            labels["app.kubernetes.io/name"] === "victoria-metrics-cluster" &&
            (labels["app.kubernetes.io/component"] ?? labels.app) === "vmselect",
        }),
      getQuery: (opts, queryName) => {
        const query = getHelmLikeQuery(opts, queryName);

        if (nodeExporterQueries[opts.category]?.includes(queryName)) {
          const or = opts.category === "cluster" ? "or on ()" : "or";

          return `(${query}) ${or} (${getOperatorLikeQuery(opts, queryName)})`;
        }

        return query && withOwnLabels(query);
      },
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default victoriaMetricsHelmProviderInjectable;
