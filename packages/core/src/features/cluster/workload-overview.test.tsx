/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { podMetricsApiInjectable } from "@freelensapp/kube-api-specifics";
import { act, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import navigateToWorkloadsOverviewInjectable from "../../common/front-end-routing/routes/cluster/workloads/overview/navigate-to-workloads-overview.injectable";
import {
  type ApplicationBuilder,
  getApplicationBuilder,
} from "../../renderer/components/test-utils/get-application-builder";
import currentPathInjectable from "../../renderer/routes/current-path.injectable";
import userPreferencesStateInjectable from "../user-preferences/common/state.injectable";

import type { PodMetricsApi } from "@freelensapp/kube-api";

import type { RenderResult } from "@testing-library/react";

describe("workload overview", () => {
  let rendered: RenderResult;
  let builder: ApplicationBuilder;

  beforeEach(async () => {
    builder = getApplicationBuilder().setEnvironmentToClusterFrame();

    // The tests follow the links to the list of pods, which loads their metrics; they stay pending.
    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.override(
        podMetricsApiInjectable,
        () => ({ list: () => new Promise(() => {}) }) as unknown as PodMetricsApi,
      );
    });

    builder.afterWindowStart(() => {
      builder.allowKubeResource({
        apiName: "pods",
        group: "",
      });
    });

    rendered = await builder.render();
  });

  const getUserPreferences = () => builder.applicationWindow.only.di.inject(userPreferencesStateInjectable);

  describe("when navigating to workload overview", () => {
    beforeEach(() => {
      builder.navigateWith(navigateToWorkloadsOverviewInjectable);
    });

    it("renders", () => {
      expect(rendered.baseElement).toMatchSnapshot();
    });

    it("shows workload overview", () => {
      expect(rendered.queryByTestId("page-for-workloads-overview")).toBeInTheDocument();
    });

    it("shows pods pie chart", () => {
      expect(rendered.queryByTestId("workload-overview-status-chart-pods")).toBeInTheDocument();
    });

    it("does not show the status cards", () => {
      expect(rendered.queryByTestId("workload-status-card-pods")).not.toBeInTheDocument();
    });

    describe("when the overview style changes to cards", () => {
      beforeEach(() => {
        act(() => {
          getUserPreferences().overviewStyle = "cards";
        });
      });

      it("renders", () => {
        expect(rendered.baseElement).toMatchSnapshot();
      });

      it("shows a status card for pods", () => {
        expect(rendered.queryByTestId("workload-status-card-pods")).toBeInTheDocument();
      });

      it("does not show the pods pie chart", () => {
        expect(rendered.queryByTestId("workload-overview-status-chart-pods")).not.toBeInTheDocument();
      });

      it("says there are no pods in any namespace while all namespaces are selected", () => {
        expect(rendered.getByTestId("workload-status-card-pods-empty")).toHaveTextContent("None in any namespace");
      });

      it("opens the list of pods from the card", () => {
        fireEvent.click(rendered.getByTestId("workload-status-card-pods"));

        expect(builder.applicationWindow.only.di.inject(currentPathInjectable).get()).toBe("/pods");
      });

      it("shows the pie charts again when the style changes back to charts", () => {
        act(() => {
          getUserPreferences().overviewStyle = "charts";
        });

        expect(rendered.queryByTestId("workload-overview-status-chart-pods")).toBeInTheDocument();
        expect(rendered.queryByTestId("workload-status-card-pods")).not.toBeInTheDocument();
      });

      describe("when one namespace is selected", () => {
        beforeEach(() => {
          builder.namespaces.add("default");
          builder.namespaces.select("default");
        });

        it("says there are no pods in the namespace", () => {
          expect(rendered.getByTestId("workload-status-card-pods-empty")).toHaveTextContent("None in this namespace");
        });
      });

      describe("when several namespaces are selected", () => {
        beforeEach(() => {
          builder.namespaces.add("default");
          builder.namespaces.add("kube-system");
          builder.namespaces.select("default");
          builder.namespaces.select("kube-system");
        });

        it("says there are no pods in the namespaces", () => {
          expect(rendered.getByTestId("workload-status-card-pods-empty")).toHaveTextContent("None in these namespaces");
        });
      });
    });

    // After the cards: every rendering moves on the ids of the drag and drop of the sidebar, which the snapshots
    // above hold.
    it("titles the pods pie chart with the number of pods", () => {
      expect(rendered.getByTestId("workload-overview-status-chart-pods-title")).toHaveTextContent("Pods (0)");
    });

    it("says there are no pods in any namespace under the pods pie chart", () => {
      expect(rendered.getByTestId("workload-overview-status-chart-pods-empty")).toHaveTextContent(
        "None in any namespace",
      );
    });

    it("opens the list of pods from the title of the pods pie chart", () => {
      fireEvent.click(rendered.getByTestId("workload-overview-status-chart-pods-title"));

      expect(builder.applicationWindow.only.di.inject(currentPathInjectable).get()).toBe("/pods");
    });
  });
});
