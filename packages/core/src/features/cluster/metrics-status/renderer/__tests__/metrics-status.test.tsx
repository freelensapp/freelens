/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent, screen } from "@testing-library/react";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../../common/cluster/cluster";
import { renderFor } from "../../../../../renderer/components/test-utils/renderFor";
import { getDiForUnitTesting } from "../../../../../renderer/getDiForUnitTesting";
import userPreferencesStateInjectable from "../../../../user-preferences/common/state.injectable";
import { ClusterMetricsStatus, settingsSettledMs } from "../metrics-status";
import requestMetricsStatusInjectable from "../request-metrics-status.injectable";

import type { IObservableValue } from "mobx";
import type { Mock } from "vitest";

import type { UserPreferencesState } from "../../../../user-preferences/common/state.injectable";
import type { MetricsServerStatus, MetricsStatus, PrometheusStatus } from "../../common/channel";
import type { RequestMetricsStatus } from "../request-metrics-status.injectable";

const source = { provider: "Helm", address: "monitoring/prometheus-server:80", isAutoDetected: false };
const answered: PrometheusStatus = {
  state: "answered",
  source,
  withData: ["nodes", "containers", "requests"],
  withoutData: [],
};
const checked = (
  prometheus: PrometheusStatus,
  metricsServer: MetricsServerStatus = { state: "answered" },
): MetricsStatus => ({ state: "checked", prometheus, metricsServer });

describe("ClusterMetricsStatus", () => {
  let cluster: Cluster;
  let isAvailable: IObservableValue<boolean>;
  let userPreferences: UserPreferencesState;
  let requestMetricsStatus: Mock<RequestMetricsStatus>;
  let unmount: () => void;

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const change = (action: () => void) => act(async () => runInAction(action));
  const line = (name: string) => screen.queryByTestId(`cluster-metrics-status-${name}`);

  const show = async (status: MetricsStatus) => {
    requestMetricsStatus.mockResolvedValue(status);
    await advance(settingsSettledMs);
  };

  beforeEach(() => {
    vi.useFakeTimers();

    const di = getDiForUnitTesting();

    requestMetricsStatus = vi.fn<RequestMetricsStatus>(async () => checked(answered));
    di.override(requestMetricsStatusInjectable, () => requestMetricsStatus);
    userPreferences = di.inject(userPreferencesStateInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    isAvailable = observable.box(true);
    Object.defineProperty(cluster, "available", { value: isAvailable });
    ({ unmount } = renderFor(di)(<ClusterMetricsStatus cluster={cluster} />));
  });

  afterEach(() => {
    unmount();
    vi.useRealTimers();
  });

  describe("the check", () => {
    it("runs once when the settings are opened", async () => {
      expect(line("checking")).toBeInTheDocument();
      expect(line("check-again")).toBeDisabled();

      await advance(settingsSettledMs * 10);

      expect(requestMetricsStatus).toHaveBeenCalledExactlyOnceWith("some-cluster-id");
      expect(line("checking")).toBeNull();
      expect(line("prometheus")).toHaveAttribute("data-level", "success");
    });

    it("runs again when the user asks for it", async () => {
      await advance(settingsSettledMs);
      requestMetricsStatus.mockResolvedValue({ state: "disconnected" });
      await act(async () => fireEvent.click(line("check-again")!));

      expect(requestMetricsStatus).toHaveBeenCalledTimes(2);
      expect(line("unchecked")).toHaveTextContent("the cluster is not connected");
      expect(line("prometheus")).toBeNull();
    });

    it.each<[string, () => void]>([
      ["the provider", () => (cluster.preferences.prometheusProvider = { type: "helm" })],
      ["the namespaces to search", () => (cluster.preferences.prometheusNamespaces = ["vm"])],
      ["fetching metrics of the cluster", () => (cluster.preferences.fetchMetrics = false)],
      ["fetching metrics of all clusters", () => (userPreferences.fetchMetrics = false)],
      ["auto-detection", () => (userPreferences.autoDetectPrometheus = false)],
      ["the connection", () => isAvailable.set(false)],
    ])("runs again once after a change of %s, and hides the old status at once", async (_name, action) => {
      await advance(settingsSettledMs);
      await change(action);

      expect(line("checking")).toBeInTheDocument();
      expect(line("prometheus")).toBeNull();
      expect(requestMetricsStatus).toHaveBeenCalledTimes(1);

      await advance(settingsSettledMs);

      expect(requestMetricsStatus).toHaveBeenCalledTimes(2);
    });

    it("waits for the last of several changes", async () => {
      await advance(settingsSettledMs);

      for (const namespace of ["a", "b", "c"]) {
        await change(() => (cluster.preferences.prometheusNamespaces = [namespace]));
        await advance(settingsSettledMs - 1);
      }

      expect(requestMetricsStatus).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(requestMetricsStatus).toHaveBeenCalledTimes(2);
    });

    it("does not run for a setting that has nothing to do with it", async () => {
      await advance(settingsSettledMs);
      await change(() => (cluster.preferences.clusterName = "renamed"));
      await advance(settingsSettledMs * 2);

      expect(requestMetricsStatus).toHaveBeenCalledTimes(1);
    });

    it("leaves out the answer about the settings of before", async () => {
      const first = Promise.withResolvers<MetricsStatus>();

      requestMetricsStatus.mockReturnValueOnce(first.promise);
      await advance(settingsSettledMs);
      await change(() => (cluster.preferences.prometheusProvider = { type: "helm" }));
      await act(async () => first.resolve({ state: "disconnected" }));

      expect(line("unchecked")).toBeNull();
      expect(line("checking")).toBeInTheDocument();

      await advance(settingsSettledMs);

      expect(line("prometheus")).toBeInTheDocument();
    });

    it("does not start after the settings are closed", async () => {
      unmount();
      await advance(settingsSettledMs * 2);

      expect(requestMetricsStatus).not.toHaveBeenCalled();
    });

    it("says why it failed, and can be repeated", async () => {
      requestMetricsStatus.mockRejectedValueOnce(new Error("no answer from main"));
      await advance(settingsSettledMs);

      expect(line("unchecked")).toHaveAttribute("data-level", "error");
      expect(line("unchecked")).toHaveTextContent("no answer from main");

      await act(async () => fireEvent.click(line("check-again")!));

      expect(line("unchecked")).toBeNull();
      expect(line("prometheus")).toBeInTheDocument();
    });
  });

  it.each<[string, string, PrometheusStatus]>([
    [
      "success",
      "Helm at monitoring/prometheus-server:80 answers, and has the metrics of the nodes, the containers, and the requests and limits.",
      answered,
    ],
    [
      "success",
      "Helm at monitoring/prometheus-server:80 (auto-detected) answers",
      { ...answered, source: { ...source, isAutoDetected: true } },
    ],
    [
      "warning",
      "has the metrics of the nodes. It has no metrics of the containers and the requests and limits, so these stay empty.",
      { ...answered, withData: ["nodes"], withoutData: ["containers", "requests"] },
    ],
    [
      "warning",
      "has the metrics of the nodes and the containers. Some of the queries failed: HTTP 422: too many samples",
      { ...answered, withData: ["nodes", "containers"], failure: { httpStatus: 422, message: "too many samples" } },
    ],
    [
      "warning",
      "answers, but has none of the metrics of this cluster that this provider reads. Check that the right provider is selected.",
      { ...answered, withData: [], withoutData: ["nodes", "containers", "requests"] },
    ],
    [
      "error",
      "The queries to Helm at monitoring/prometheus-server:80 failed: HTTP 403: forbidden",
      { state: "failed", source, failure: { httpStatus: 403, message: "forbidden" } },
    ],
    [
      "error",
      "The search for Prometheus failed: No answer in time",
      { state: "failed", failure: { message: "No answer in time" } },
    ],
    [
      "error",
      "No Prometheus service was found in the namespaces to search.",
      { state: "not-found", namespaces: ["a", "b"], forbiddenNamespaces: [] },
    ],
    [
      "error",
      "No Prometheus service of the provider Helm was found in the namespaces to search. You may not list the services in b.",
      { state: "not-found", provider: "Helm", namespaces: ["a", "b"], forbiddenNamespaces: ["b"] },
    ],
    [
      "error",
      "You may not list the services in any of them.",
      { state: "not-found", namespaces: ["a", "b"], forbiddenNamespaces: ["a", "b"] },
    ],
    ["info", "auto-detection is turned off in the preferences", { state: "auto-detection-off" }],
  ])("shows as %s: %s", async (level, text, prometheus) => {
    await show(checked(prometheus));

    expect(line("prometheus")).toHaveAttribute("data-level", level);
    expect(line("prometheus")).toHaveTextContent(text);
  });

  it("claims no missing permission when no namespace is forbidden", async () => {
    await show(checked({ state: "not-found", namespaces: [], forbiddenNamespaces: [] }));

    expect(line("prometheus")).not.toHaveTextContent("You may not");
  });

  it.each<[string, string, MetricsServerStatus]>([
    ["success", "Metrics Server answers.", { state: "answered" }],
    ["info", "Metrics Server is not installed.", { state: "not-installed" }],
    [
      "warning",
      "Metrics Server gives no usage of the nodes: HTTP 403: forbidden",
      { state: "failed", failure: { httpStatus: 403, message: "forbidden" } },
    ],
  ])("shows as %s: %s", async (level, text, metricsServer) => {
    await show(checked(answered, metricsServer));

    expect(line("metrics-server")).toHaveAttribute("data-level", level);
    expect(line("metrics-server")).toHaveTextContent(text);
  });

  it("says that nothing was checked while fetching metrics is disabled", async () => {
    await show({ state: "fetching-disabled" });

    expect(line("unchecked")).toHaveAttribute("data-level", "info");
    expect(line("unchecked")).toHaveTextContent("fetching metrics is disabled");
  });
});
