/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { ClusterNoMetrics } from "./cluster-no-metrics";

import type { ClusterPrometheusPreferences } from "../../../common/cluster-types";

describe("ClusterNoMetrics", () => {
  let getMessage: (preferences: ClusterPrometheusPreferences, autoDetectPrometheus: boolean) => string | null;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(navigateToEntitySettingsInjectable, () => () => {});

    getMessage = (preferences, autoDetectPrometheus) => {
      di.override(
        hostedClusterInjectable,
        () => new Cluster({ contextName: "some-context", id: "some-id", kubeConfigPath: "/some/path", preferences }),
      );
      runInAction(() => {
        di.inject(userPreferencesStateInjectable).autoDetectPrometheus = autoDetectPrometheus;
      });

      return renderFor(di)(<ClusterNoMetrics className="" />).getByTestId("no-metrics-message").textContent;
    };
  });

  it.each([
    ["Auto Detect Prometheus", {}, true],
    ["a chosen provider", { prometheusProvider: { type: "operator" } }, true],
    ["a chosen provider and auto-detection off", { prometheusProvider: { type: "operator" } }, false],
  ])("says where Prometheus is looked up with %s", (_, preferences, autoDetectPrometheus) => {
    const message = getMessage(preferences, autoDetectPrometheus);

    expect(message).toContain("only in the namespaces listed in the cluster settings");
    expect(message).not.toContain("turned off");
  });

  it("says that auto-detection is turned off", () => {
    const message = getMessage({}, false);

    expect(message).toContain("Auto-detection of Prometheus is turned off in the preferences");
    expect(message).not.toContain("only in the namespaces");
  });

  it("says nothing about the lookup when the user set the address", () => {
    const message = getMessage(
      {
        prometheusProvider: { type: "operator" },
        prometheus: { namespace: "some-team", service: "my-prometheus", port: 9090, prefix: "" },
      },
      true,
    );

    expect(message).toContain("Metrics are not available");
    expect(message).not.toContain("only in the namespaces");
    expect(message).not.toContain("turned off");
  });
});
