/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { ClusterFetchMetricsSetting } from "../fetch-metrics-setting";

import type { RenderResult } from "@testing-library/react";

describe("ClusterFetchMetricsSetting", () => {
  let cluster: Cluster;
  let rendered: RenderResult;

  const choose = async (label: string) => {
    await userEvent.click(rendered.getByRole("combobox"));
    await userEvent.click(await rendered.findByRole("option", { name: label }));
  };

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.inject(userPreferencesStateInjectable).fetchMetrics = false;
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    rendered = renderFor(di)(<ClusterFetchMetricsSetting cluster={cluster} />);
  });

  it("says what the global preferences are while the cluster has no choice of its own", () => {
    expect(rendered.getByText("From the global preferences (disabled)")).toBeTruthy();
  });

  it("stores the choice of the cluster, and clears it to follow the global preferences again", async () => {
    await choose("Enabled");
    expect(cluster.preferences.fetchMetrics).toBe(true);

    await choose("Disabled");
    expect(cluster.preferences.fetchMetrics).toBe(false);

    await choose("From the global preferences (disabled)");
    expect(cluster.preferences.fetchMetrics).toBeUndefined();
  });
});
