/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { autorun, computed, observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import requestClusterMetricsByNodeNamesInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import selectedMetricsTimeRangeInjectable from "./overview/selected-metrics-time-range.injectable";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { IObservableValue } from "mobx";

import type { MetricNodeRole } from "./overview/storage.injectable";

describe("cluster-overview-metrics injectable", () => {
  const timestamps = { start: 100, end: 200, range: 100 };
  const sentTimestamps = { ...timestamps, signal: expect.any(AbortSignal) };

  const setup = ({
    role,
    masterNodes,
    workerNodes,
  }: {
    role: MetricNodeRole;
    masterNodes: string[];
    workerNodes: string[];
  }) => {
    const di = getDiForUnitTesting();
    const requestClusterMetricsByNodeNames = vi.fn().mockResolvedValue({});
    const nodes = (role === "master" ? masterNodes : workerNodes).map((name) => ({ getName: () => name }));

    di.override(requestClusterMetricsByNodeNamesInjectable, () => requestClusterMetricsByNodeNames);
    di.override(
      selectedMetricsTimeRangeInjectable,
      () => ({ timestamps: computed(() => timestamps), value: computed(() => ({ duration: 100 })) }) as never,
    );
    di.override(
      selectedNodeRoleForMetricsInjectable,
      () =>
        ({
          value: computed(() => role),
          nodes: computed(() => nodes),
          hasMasterNodes: computed(() => masterNodes.length > 0),
          hasWorkerNodes: computed(() => workerNodes.length > 0),
          set: vi.fn(),
        }) as never,
    );

    di.inject(clusterOverviewMetricsInjectable).value.get();

    return { requestClusterMetricsByNodeNames };
  };

  it("does not filter by node names when the cluster only has worker nodes", () => {
    const { requestClusterMetricsByNodeNames } = setup({
      role: "worker",
      masterNodes: [],
      workerNodes: ["worker-1", "worker-2"],
    });

    expect(requestClusterMetricsByNodeNames).toHaveBeenCalledWith([], sentTimestamps);
  });

  it("does not filter by node names when the cluster only has master nodes", () => {
    const { requestClusterMetricsByNodeNames } = setup({
      role: "master",
      masterNodes: ["master-1"],
      workerNodes: [],
    });

    expect(requestClusterMetricsByNodeNames).toHaveBeenCalledWith([], sentTimestamps);
  });

  it("does not filter by node names before the nodes are loaded", () => {
    const { requestClusterMetricsByNodeNames } = setup({
      role: "worker",
      masterNodes: [],
      workerNodes: [],
    });

    expect(requestClusterMetricsByNodeNames).toHaveBeenCalledWith([], sentTimestamps);
  });

  it("filters by the worker node names when the cluster has both roles and worker is selected", () => {
    const { requestClusterMetricsByNodeNames } = setup({
      role: "worker",
      masterNodes: ["master-1"],
      workerNodes: ["worker-1", "worker-2"],
    });

    expect(requestClusterMetricsByNodeNames).toHaveBeenCalledWith(["worker-1", "worker-2"], sentTimestamps);
  });

  it("filters by the master node names when the cluster has both roles and master is selected", () => {
    const { requestClusterMetricsByNodeNames } = setup({
      role: "master",
      masterNodes: ["master-1"],
      workerNodes: ["worker-1", "worker-2"],
    });

    expect(requestClusterMetricsByNodeNames).toHaveBeenCalledWith(["master-1"], sentTimestamps);
  });

  describe("given a cluster with both roles, while the overview is shown", () => {
    const node = (name: string) => ({ getName: () => name });

    let role: IObservableValue<MetricNodeRole>;
    let workerNodes: IObservableValue<{ getName: () => string }[]>;
    let selectedTimestamps: IObservableValue<typeof timestamps>;
    let sent: { nodeNames: string[]; signal: AbortSignal; resolve: (value: object) => void }[];
    let dispose: () => void;

    const flush = () => new Promise((resolve) => setTimeout(resolve));

    beforeEach(() => {
      const di = getDiForUnitTesting();

      role = observable.box<MetricNodeRole>("worker");
      workerNodes = observable.box([node("worker-1"), node("worker-2")], { deep: false });
      selectedTimestamps = observable.box(timestamps, { deep: false });
      sent = [];

      di.override(
        requestClusterMetricsByNodeNamesInjectable,
        () => (nodeNames, params) =>
          new Promise((resolve) => {
            sent.push({ nodeNames, signal: params?.signal as AbortSignal, resolve });
          }),
      );
      di.override(
        selectedMetricsTimeRangeInjectable,
        () =>
          ({
            timestamps: computed(() => selectedTimestamps.get()),
            value: computed(() => ({ duration: 100 })),
          }) as never,
      );
      di.override(
        selectedNodeRoleForMetricsInjectable,
        () =>
          ({
            value: computed(() => role.get()),
            nodes: computed(() => (role.get() === "master" ? [node("master-1")] : workerNodes.get().slice())),
            hasMasterNodes: computed(() => true),
            hasWorkerNodes: computed(() => true),
            set: vi.fn(),
          }) as never,
      );

      const metrics = di.inject(clusterOverviewMetricsInjectable);

      dispose = autorun(() => metrics.value.get());
    });

    afterEach(() => {
      dispose();
    });

    it("sends the queries once", () => {
      expect(sent.map(({ nodeNames }) => nodeNames)).toEqual([["worker-1", "worker-2"]]);
    });

    it("sends nothing when a node changes but keeps its name and role", async () => {
      sent[0].resolve({});
      await flush();

      runInAction(() => workerNodes.set([node("worker-2"), node("worker-1")]));
      await flush();

      expect(sent).toHaveLength(1);
    });

    it("sends the queries again when the set of node names changes", async () => {
      sent[0].resolve({});
      await flush();

      runInAction(() => workerNodes.set([node("worker-1"), node("worker-3")]));

      expect(sent.map(({ nodeNames }) => nodeNames)).toEqual([
        ["worker-1", "worker-2"],
        ["worker-1", "worker-3"],
      ]);
    });

    describe("when the minute ticks while a refresh runs", () => {
      beforeEach(() => {
        runInAction(() => selectedTimestamps.set({ start: 160, end: 260, range: 100 }));
      });

      it("sends nothing, and does not cancel the running refresh", () => {
        expect(sent).toHaveLength(1);
        expect(sent[0].signal.aborted).toBe(false);
      });

      it("sends the next refresh once the running one settles", async () => {
        sent[0].resolve({});
        await flush();

        expect(sent).toHaveLength(2);
      });
    });

    it("replaces a running refresh, and cancels it, when the user selects another role", () => {
      runInAction(() => role.set("master"));

      expect(sent.map(({ nodeNames }) => nodeNames)).toEqual([["worker-1", "worker-2"], ["master-1"]]);
      expect(sent[0].signal.aborted).toBe(true);
    });
  });
});
