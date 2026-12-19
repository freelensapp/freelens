/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { HorizontalPodAutoscaler } from "@freelensapp/kube-object";
import { within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import hostedClusterInjectable from "../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import { HorizontalPodAutoscalerDetails } from "./details";

import type { StrictReactNode } from "@freelensapp/utilities";

import type { RenderResult } from "@testing-library/react";

import type { DiRender } from "../test-utils/renderFor";

vi.mock("@freelensapp/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@freelensapp/routing")>()),
  Link: ({ children }: { children: StrictReactNode }) => children,
}));

const hpaV2 = {
  apiVersion: "autoscaling/v2",
  kind: "HorizontalPodAutoscaler",
  metadata: {
    name: "hpav2",
    resourceVersion: "1",
    uid: "hpav2",
    namespace: "default",
    selfLink: "/apis/autoscaling/v2/namespaces/default/horizontalpodautoscalers/hpav2",
  },
  spec: {
    maxReplicas: 10,
    scaleTargetRef: {
      kind: "Deployment",
      name: "hpav2deployment",
      apiVersion: "apps/v1",
    },
  },
};

describe("<HpaDetails/>", () => {
  let result: RenderResult;
  let render: DiRender;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-store-path");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );

    render = renderFor(di);
  });

  it("renders", () => {
    const hpa = new HorizontalPodAutoscaler(hpaV2);

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.baseElement).toMatchSnapshot();
  });

  it("does not show metrics table if no metrics found", () => {
    const hpa = new HorizontalPodAutoscaler(hpaV2);

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.queryByTestId("hpa-metrics")).toBeNull();
  });

  describe("behavior", () => {
    it("shows both scaling rules", () => {
      const hpa = new HorizontalPodAutoscaler({
        ...hpaV2,
        spec: {
          ...hpaV2.spec,
          behavior: {
            scaleUp: {
              stabilizationWindowSeconds: 0,
              selectPolicy: "Max",
              tolerance: "0.05",
              policies: [
                { type: "Pods", value: 4, periodSeconds: 15 },
                { type: "Percent", value: 100, periodSeconds: 30 },
              ],
            },
            scaleDown: {
              stabilizationWindowSeconds: 300,
              selectPolicy: "Min",
              policies: [{ type: "Percent", value: 10, periodSeconds: 60 }],
            },
          },
        },
      });

      result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

      const scaleUp = within(result.getByTestId("hpa-behavior-scale-up"));

      expect(scaleUp.getByText("Scale Up")).toBeInTheDocument();
      expect(scaleUp.getByText("Stabilization Window").nextSibling).toHaveTextContent("0s");
      expect(scaleUp.getByText("Select Policy").nextSibling).toHaveTextContent("Max");
      expect(scaleUp.getByText("Tolerance").nextSibling).toHaveTextContent("0.05");

      const scaleUpPolicies = Array.from(
        result.getByTestId("hpa-behavior-scale-up-policies").querySelectorAll(".TableRow"),
        (row) => row.textContent,
      );

      expect(scaleUpPolicies).toEqual(["Pods415s", "Percent10030s"]);

      const scaleDown = within(result.getByTestId("hpa-behavior-scale-down"));

      expect(scaleDown.getByText("Scale Down")).toBeInTheDocument();
      expect(scaleDown.getByText("Stabilization Window").nextSibling).toHaveTextContent("300s");
      expect(scaleDown.getByText("Select Policy").nextSibling).toHaveTextContent("Min");
      expect(scaleDown.queryByText("Tolerance")).toBeNull();

      const scaleDownPolicies = Array.from(
        result.getByTestId("hpa-behavior-scale-down-policies").querySelectorAll(".TableRow"),
        (row) => row.textContent,
      );

      expect(scaleDownPolicies).toEqual(["Percent1060s"]);
    });

    it("shows only the scaling rule the object has", () => {
      const hpa = new HorizontalPodAutoscaler({
        ...hpaV2,
        spec: {
          ...hpaV2.spec,
          behavior: {
            scaleDown: {
              selectPolicy: "Disabled",
            },
          },
        },
      });

      result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

      expect(result.getByTestId("hpa-behavior")).toBeInTheDocument();
      expect(result.queryByTestId("hpa-behavior-scale-up")).toBeNull();

      const scaleDown = within(result.getByTestId("hpa-behavior-scale-down"));

      expect(scaleDown.getByText("Select Policy").nextSibling).toHaveTextContent("Disabled");
      expect(scaleDown.queryByText("Stabilization Window")).toBeNull();
      expect(scaleDown.queryByText("Tolerance")).toBeNull();
      expect(result.queryByTestId("hpa-behavior-scale-down-policies")).toBeNull();
    });

    it("does not show the behavior without it", () => {
      const hpa = new HorizontalPodAutoscaler(hpaV2);

      result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

      expect(result.queryByTestId("hpa-behavior")).toBeNull();
      expect(result.queryByText("Behavior")).toBeNull();
    });
  });

  it("shows proper metric name for autoscaling/v1", () => {
    const hpa = new HorizontalPodAutoscaler({
      apiVersion: "autoscaling/v1",
      kind: "HorizontalPodAutoscaler",
      metadata: {
        name: "hpav1",
        resourceVersion: "1",
        uid: "hpav1",
        namespace: "default",
        selfLink: "/apis/autoscaling/v1/namespaces/default/horizontalpodautoscalers/hpav1",
      },
      spec: {
        maxReplicas: 10,
        scaleTargetRef: {
          kind: "Deployment",
          name: "hpav1deployment",
          apiVersion: "apps/v1",
        },
        targetCPUUtilizationPercentage: 80,
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText("CPU Utilization percentage")).toBeInTheDocument();
  });

  it("shows proper metric name for container resource metrics", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "ContainerResource",
            containerResource: {
              name: "cpu",
              container: "nginx",
              target: {
                type: "Utilization",
                averageUtilization: 60,
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText("Resource cpu on Pods")).toBeInTheDocument();
  });

  it("shows proper metric name for resource metrics", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "Resource",
            resource: {
              name: "cpu",
              target: {
                type: "Utilization",
                averageUtilization: 50,
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText("Resource cpu on Pods")).toBeInTheDocument();
  });

  it("shows proper metric name for pod metrics for hpa v2", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "Pods",
            pods: {
              metric: {
                name: "packets-per-second",
              },
              target: {
                type: "AverageValue",
                averageValue: "1k",
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText("packets-per-second on Pods")).toBeInTheDocument();
  });

  it("shows proper metric name for pod metrics for hpa v2beta1", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "Pods",
            pods: {
              metricName: "packets-per-second",
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText("packets-per-second on Pods")).toBeInTheDocument();
  });

  it("shows proper metric name for object metrics for hpa v2", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "Object",
            object: {
              metric: {
                name: "requests-per-second",
              },
              target: {
                type: "Value",
                value: "10k",
              },
              describedObject: {
                kind: "Service",
                name: "nginx",
                apiVersion: "v1",
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText(/requests-per-second/)).toHaveTextContent("requests-per-second onService/nginx");
  });

  it("shows proper metric name for object metrics for hpa v2beta1", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "Object",
            object: {
              metricName: "requests-per-second",
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText("requests-per-second")).toBeInTheDocument();
  });

  it("shows proper metric name for external metrics for hpa v2", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "External",
            external: {
              metric: {
                name: "queue_messages_ready",
                selector: {
                  matchLabels: { queue: "worker_tasks" },
                },
              },
              target: {
                type: "AverageValue",
                averageValue: "30",
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText('queue_messages_ready on {"matchLabels":{"queue":"worker_tasks"}}')).toBeInTheDocument();
  });

  it("shows proper metric name for external metrics for hpa v2beta1", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            type: "External",
            external: {
              metricName: "queue_messages_ready",
              metricSelector: {
                matchLabels: { queue: "worker_tasks" },
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.getByText('queue_messages_ready on {"matchLabels":{"queue":"worker_tasks"}}')).toBeInTheDocument();
  });

  it("shows unknown metrics with lack of metric type", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          // @ts-ignore
          {
            resource: {
              name: "cpu",
              target: {
                type: "Utilization",
                averageUtilization: 50,
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.baseElement).toMatchSnapshot();
  });

  it("shows unknown metrics with with unusual type", () => {
    const hpa = new HorizontalPodAutoscaler({
      ...hpaV2,
      spec: {
        ...hpaV2.spec,
        metrics: [
          {
            // @ts-ignore
            type: "Unusual",
            resource: {
              name: "cpu",
              target: {
                type: "Utilization",
                averageUtilization: 50,
              },
            },
          },
        ],
      },
    });

    result = render(<HorizontalPodAutoscalerDetails object={hpa} />);

    expect(result.baseElement).toMatchSnapshot();
  });
});
