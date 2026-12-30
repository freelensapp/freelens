/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";

import { Job } from "@freelensapp/kube-object";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { JobDetails } from "./job-details";
import jobStoreInjectable from "./store.injectable";

import type { JobSpec, JobStatus } from "@freelensapp/kube-object";

import type { DiRender } from "../test-utils/renderFor";
import type { PodStore } from "../workloads-pods/store";
import type { JobStore } from "./store";

const template: JobSpec["template"] = {
  metadata: {},
  spec: { containers: [{ name: "main", image: "busybox" }], restartPolicy: "Never" },
};

const createJob = (spec: Omit<JobSpec, "template">, status?: JobStatus) =>
  new Job({
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: {
      name: "some-job",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/batch/v1/namespaces/default/jobs/some-job",
      uid: "some-job-uid",
    },
    spec: { ...spec, template },
    status,
  });

const getItem = (container: HTMLElement, name: string) =>
  Array.from(container.querySelectorAll(".DrawerItem")).find(
    (element) => element.querySelector(".name")?.textContent === name,
  );

const getValueOf = (container: HTMLElement, name: string) =>
  getItem(container, name)?.querySelector(".value")?.textContent ?? null;

const getStatusOf = (container: HTMLElement) =>
  getItem(container, "Status")?.querySelector(".value .badge")?.textContent ?? null;

describe("<JobDetails />", () => {
  let render: DiRender;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(subscribeStoresInjectable, () => () => () => {});
    di.override(
      podStoreInjectable,
      () =>
        ({
          isLoaded: true,
          getPodKubeMetrics: () => ({ cpu: 0, memory: 0 }),
          loadKubeMetrics: async () => {},
        }) as unknown as PodStore,
    );
    di.override(jobStoreInjectable, () => ({ getChildPods: () => [] }) as unknown as JobStore);

    render = renderFor(di);
  });

  describe("given a Job that sets the failure, success and index settings", () => {
    let container: HTMLElement;

    beforeEach(() => {
      const job = createJob(
        {
          completions: 6,
          parallelism: 2,
          completionMode: "Indexed",
          backoffLimit: 6,
          backoffLimitPerIndex: 1,
          maxFailedIndexes: 3,
          ttlSecondsAfterFinished: 600,
          podReplacementPolicy: "Failed",
          managedBy: "kueue.x-k8s.io/multikueue",
          podFailurePolicy: {
            rules: [
              {
                action: "FailIndex",
                onExitCodes: { containerName: "main", operator: "In", values: [1, 42] },
              },
              {
                action: "Ignore",
                onPodConditions: [{ type: "DisruptionTarget", status: "True" }],
              },
              {
                action: "Count",
                onExitCodes: { operator: "NotIn", values: [0] },
              },
            ],
          },
          successPolicy: {
            rules: [{ succeededIndexes: "0-2", succeededCount: 2 }, { succeededCount: 4 }],
          },
        },
        {
          active: 2,
          ready: 1,
          succeeded: 1,
          failed: 3,
          terminating: 1,
          completedIndexes: "0",
          failedIndexes: "1,3-4",
        },
      );

      ({ container } = render(<JobDetails object={job} />));
    });

    it("shows the backoff limits and the max failed indexes", () => {
      expect(getValueOf(container, "Backoff Limit")).toBe("6");
      expect(getValueOf(container, "Backoff Limit Per Index")).toBe("1");
      expect(getValueOf(container, "Max Failed Indexes")).toBe("3");
    });

    it("shows the TTL after finished in seconds", () => {
      expect(getValueOf(container, "TTL Seconds After Finished")).toBe("10m");
    });

    it("shows the pod replacement policy and the controller that manages the Job", () => {
      expect(getValueOf(container, "Pod Replacement Policy")).toBe("Failed");
      expect(getValueOf(container, "Managed By")).toBe("kueue.x-k8s.io/multikueue");
    });

    it("shows each rule of the pod failure policy with its action", () => {
      const rules = Array.from(
        getItem(container, "Pod Failure Policy")?.querySelectorAll(".value > div") ?? [],
        (rule) => rule.textContent,
      );

      expect(rules).toEqual([
        "FailIndexexit code of container main in 1, 42",
        "Ignorepod condition DisruptionTarget=True",
        "Countexit code not in 0",
      ]);
    });

    it("shows each rule of the success policy", () => {
      const rules = Array.from(
        getItem(container, "Success Policy")?.querySelectorAll(".value > div") ?? [],
        (rule) => rule.textContent,
      );

      expect(rules).toEqual(["succeeded indexes 0-2, succeeded count 2", "succeeded count 4"]);
    });

    it("shows the failed indexes", () => {
      expect(getValueOf(container, "Failed Indexes")).toBe("1,3-4");
    });

    it("shows the terminating pods in the pods statuses", () => {
      expect(getValueOf(container, "Pods Statuses")).toBe(
        "2 Active (1 Ready) / 1 Succeeded / 3 Failed / 1 Terminating",
      );
    });
  });

  describe("given a plain Job", () => {
    let container: HTMLElement;

    beforeEach(() => {
      const job = createJob({ completions: 1, parallelism: 1 }, { active: 1, startTime: "2026-01-01T00:00:00Z" });

      ({ container } = render(<JobDetails object={job} />));
    });

    it("shows the Job as running while it has no conditions", () => {
      expect(getStatusOf(container)).toBe("Running");
    });

    it.each([
      "Backoff Limit",
      "Backoff Limit Per Index",
      "Max Failed Indexes",
      "TTL Seconds After Finished",
      "Pod Failure Policy",
      "Success Policy",
      "Pod Replacement Policy",
      "Managed By",
      "Failed Indexes",
    ])("does not show %s", (name) => {
      expect(getValueOf(container, name)).toBeNull();
    });

    it("shows the pods statuses without terminating pods", () => {
      expect(getValueOf(container, "Pods Statuses")).toBe("1 Active / 0 Succeeded / 0 Failed");
    });
  });

  it("shows a Job that has not started as pending", () => {
    const job = createJob({});
    const { container } = render(<JobDetails object={job} />);

    expect(getStatusOf(container)).toBe("Pending");
  });

  it("shows the backoff limit that the API server defaults with a backoff limit per index as unlimited", () => {
    const job = createJob({ backoffLimit: 2147483647, backoffLimitPerIndex: 1, completionMode: "Indexed" });
    const { container } = render(<JobDetails object={job} />);

    expect(getValueOf(container, "Backoff Limit")).toBe("unlimited");
  });

  it("shows a TTL after finished of zero", () => {
    const job = createJob({ ttlSecondsAfterFinished: 0 });
    const { container } = render(<JobDetails object={job} />);

    expect(getValueOf(container, "TTL Seconds After Finished")).toBe("0s");
  });
});
