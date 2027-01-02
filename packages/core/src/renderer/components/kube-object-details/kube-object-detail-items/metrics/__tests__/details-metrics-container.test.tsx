/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod } from "@freelensapp/kube-object";
import { screen } from "@testing-library/react";
import { computed, observable, runInAction } from "mobx";
import { act } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import navigateToEntitySettingsInjectable from "../../../../../../common/front-end-routing/routes/entity-settings/navigate-to-entity-settings.injectable";
import hostedClusterInjectable from "../../../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../../../getDiForUnitTesting";
import { renderFor } from "../../../../test-utils/renderFor";
import { DetailsMetricsContainer } from "../details-metrics-container";

import type { IObservableValue } from "mobx";

import type { MetricsState } from "../../../../../api/catalog/entity/metrics-state.injectable";

describe("DetailsMetricsContainer", () => {
  let state: IObservableValue<MetricsState>;

  beforeEach(() => {
    const di = getDiForUnitTesting();
    const pod = new Pod({
      apiVersion: "v1",
      kind: "Pod",
      metadata: {
        name: "some-pod",
        namespace: "default",
        uid: "some-uid",
        resourceVersion: "1",
        selfLink: "/api/v1/namespaces/default/pods/some-pod",
      },
      spec: { containers: [] },
    } as never);

    di.override(hostedClusterInjectable, () => undefined);
    di.override(navigateToEntitySettingsInjectable, () => () => {});
    state = observable.box<MetricsState>("shown");

    renderFor(di)(
      <DetailsMetricsContainer
        object={pod}
        metricsState={state}
        metrics={computed(() => [
          { id: "first", Component: () => <div data-testid="metrics" /> },
          { id: "second", Component: () => <div data-testid="metrics" /> },
        ])}
      />,
    );
  });

  it("shows the metrics that are fetched", () => {
    expect(screen.getAllByTestId("metrics")).toHaveLength(2);
    expect(screen.queryByTestId("metrics-disabled-message")).toBeNull();
  });

  it("says once, in the place of all of them, that fetching metrics is disabled", () => {
    act(() => runInAction(() => state.set("disabled")));

    expect(screen.queryByTestId("metrics")).toBeNull();
    expect(screen.getAllByTestId("metrics-disabled-message")).toHaveLength(1);
  });
});
