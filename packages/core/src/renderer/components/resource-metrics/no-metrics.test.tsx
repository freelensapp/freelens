/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import navigateToEntitySettingsInjectable from "../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { NoMetrics } from "./no-metrics";

import type { DiContainer } from "@ogre-tools/injectable";

describe("NoMetrics", () => {
  const navigateToEntitySettings = vi.fn();
  let di: DiContainer;

  beforeEach(() => {
    di = getDiForUnitTesting();
    navigateToEntitySettings.mockClear();
    di.override(navigateToEntitySettingsInjectable, () => navigateToEntitySettings);
  });

  it("opens the settings that show why there are no metrics", () => {
    di.override(
      hostedClusterInjectable,
      () => new Cluster({ contextName: "some-context", id: "some-id", kubeConfigPath: "/some/kubeconfig" }),
    );
    renderFor(di)(<NoMetrics />);
    fireEvent.click(screen.getByText("Check the metrics status"));

    expect(screen.getByTestId("no-resource-metrics-message")).toHaveTextContent("Metrics not available at the moment");
    expect(navigateToEntitySettings).toHaveBeenCalledExactlyOnceWith("some-id", "metrics");
  });

  it("has no link outside a cluster", () => {
    di.override(hostedClusterInjectable, () => undefined);
    renderFor(di)(<NoMetrics />);

    expect(screen.getByTestId("no-resource-metrics-message")).toBeInTheDocument();
    expect(screen.queryByText("Check the metrics status")).toBeNull();
  });
});
