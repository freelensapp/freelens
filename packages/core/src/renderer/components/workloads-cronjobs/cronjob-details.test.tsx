/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";

import { CronJob } from "@freelensapp/kube-object";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import storesAndApisCanBeCreatedInjectable from "../../stores-apis-can-be-created.injectable";
import { renderFor } from "../test-utils/renderFor";
import jobStoreInjectable from "../workloads-jobs/store.injectable";
import { CronJobDetails } from "./cronjob-details";
import cronJobStoreInjectable from "./store.injectable";

import type { JobSpec } from "@freelensapp/kube-object";

import type { DiRender } from "../test-utils/renderFor";
import type { JobStore } from "../workloads-jobs/store";
import type { CronJobStore } from "./store";

const createCronJob = (jobSpec: Omit<JobSpec, "template">) =>
  new CronJob({
    apiVersion: "batch/v1",
    kind: "CronJob",
    metadata: {
      name: "some-cron-job",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/apis/batch/v1/namespaces/default/cronjobs/some-cron-job",
      uid: "some-cron-job-uid",
    },
    spec: {
      schedule: "*/5 * * * *",
      jobTemplate: {
        metadata: {},
        spec: {
          ...jobSpec,
          template: {
            metadata: {},
            spec: { containers: [{ name: "main", image: "busybox" }], restartPolicy: "Never" },
          },
        },
      },
    },
  });

const getValueOf = (container: HTMLElement, name: string) =>
  Array.from(container.querySelectorAll(".DrawerItem"))
    .find((element) => element.querySelector(".name")?.textContent === name)
    ?.querySelector(".value")?.textContent ?? null;

describe("<CronJobDetails />", () => {
  let render: DiRender;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(subscribeStoresInjectable, () => () => () => {});
    di.override(jobStoreInjectable, () => ({ getJobsByOwner: () => [] }) as unknown as JobStore);
    di.override(cronJobStoreInjectable, () => ({ getActiveJobsNum: () => 0 }) as unknown as CronJobStore);

    render = renderFor(di);
  });

  it("shows the backoff limit and the TTL after finished that the job template sets", () => {
    const cronJob = createCronJob({ backoffLimit: 6, ttlSecondsAfterFinished: 600, activeDeadlineSeconds: 90 });
    const { container } = render(<CronJobDetails object={cronJob} />);

    expect(getValueOf(container, "Backoff Limit")).toBe("6");
    expect(getValueOf(container, "TTL Seconds After Finished")).toBe("10m");
    expect(getValueOf(container, "Active Deadline Seconds")).toBe("90s");
  });

  it("does not show the backoff limit and the TTL after finished that the job template leaves out", () => {
    const cronJob = createCronJob({});
    const { container } = render(<CronJobDetails object={cronJob} />);

    expect(getValueOf(container, "Backoff Limit")).toBeNull();
    expect(getValueOf(container, "TTL Seconds After Finished")).toBeNull();
  });

  it("shows the parallelism and the completions that the job template sets", () => {
    const cronJob = createCronJob({ parallelism: 2, completions: 4 });
    const { container } = render(<CronJobDetails object={cronJob} />);

    expect(getValueOf(container, "Parallelism")).toBe("2");
    expect(getValueOf(container, "Completions")).toBe("4");
  });

  it("does not show the parallelism and the completions that the job template leaves out", () => {
    const cronJob = createCronJob({});
    const { container } = render(<CronJobDetails object={cronJob} />);

    expect(getValueOf(container, "Parallelism")).toBeNull();
    expect(getValueOf(container, "Completions")).toBeNull();
  });

  it("shows a backoff limit of the largest int32 as unlimited", () => {
    const cronJob = createCronJob({ backoffLimit: 2147483647, backoffLimitPerIndex: 1, completionMode: "Indexed" });
    const { container } = render(<CronJobDetails object={cronJob} />);

    expect(getValueOf(container, "Backoff Limit")).toBe("unlimited");
  });
});
