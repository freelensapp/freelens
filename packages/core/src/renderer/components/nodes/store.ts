/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cpuUnitsToNumber, unitsToBytes } from "@freelensapp/utilities";
import autoBind from "auto-bind";
import { sum } from "es-toolkit";
import { computed, observable } from "mobx";
import { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";

import type { NodeApi, NodeMetricsApi } from "@freelensapp/kube-api";
import type { Node, NodeMetrics } from "@freelensapp/kube-object";

import type { IComputedValue } from "mobx";

import type { KubeObjectStoreDependencies, KubeObjectStoreOptions } from "../../../common/k8s-api/kube-object.store";

export interface NodeStoreDependencies extends KubeObjectStoreDependencies {
  readonly nodeMetricsApi: NodeMetricsApi;
  readonly metricsFetchingEnabled: IComputedValue<boolean>;
}

export class NodeStore extends KubeObjectStore<Node, NodeApi> {
  constructor(
    protected readonly dependencies: NodeStoreDependencies,
    api: NodeApi,
    opts?: KubeObjectStoreOptions,
  ) {
    super(dependencies, api, opts);

    autoBind(this);
  }

  readonly kubeMetrics = observable.array<NodeMetrics>([]);

  @computed private get kubeMetricsByNode(): Map<string, NodeMetrics> {
    return new Map(this.kubeMetrics.map((metric) => [metric.getName(), metric]));
  }

  /**
   * Resolves with whether the metrics were loaded. The ones loaded before stay when the request failed, and are dropped
   * when fetching metrics is disabled.
   */
  async loadKubeMetrics(): Promise<boolean> {
    if (!this.dependencies.metricsFetchingEnabled.get()) {
      this.kubeMetrics.clear();

      return false;
    }

    try {
      const metrics = await this.dependencies.nodeMetricsApi.list();

      this.kubeMetrics.replace(metrics ?? []);

      return true;
    } catch (error) {
      console.warn("loadKubeMetrics failed", error);

      return false;
    }
  }

  @computed get masterNodes() {
    return this.items.filter((node) => node.isMasterNode());
  }

  @computed get workerNodes() {
    return this.items.filter((node) => !node.isMasterNode());
  }

  getWarningsCount(): number {
    return sum(this.items.map((node) => node.getWarningConditions().length));
  }

  getNodeKubeMetrics(node: Node) {
    const metrics = this.kubeMetricsByNode.get(node.getName());

    if (!metrics) return { cpu: NaN, memory: NaN };

    if (metrics && metrics.usage) {
      return {
        cpu: Number(cpuUnitsToNumber(metrics.usage.cpu)) || 0,
        memory: Number(unitsToBytes(metrics.usage.memory)) || 0,
      };
    }

    return {
      cpu: 0,
      memory: 0,
    };
  }
}
