/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod } from "@freelensapp/kube-object";
import { disposer } from "@freelensapp/utilities";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import portForwardStoreInjectable from "../../../port-forward/port-forward-store/port-forward-store.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { PodDetailsContainer } from "../pod-details-container";

import type { Container, PodContainerStatus, PodStatus } from "@freelensapp/kube-object";

vi.mock("../pod-container-env", () => ({
  ContainerEnvironment: () => null,
}));

describe("pod-details-container", () => {
  it("renders container resize policy", () => {
    const di = getDiForUnitTesting();

    di.override(portForwardStoreInjectable, () => ({
      watch: () => disposer(),
    }));

    const render = renderFor(di);
    const pod = new Pod({
      apiVersion: "v1",
      kind: "Pod",
      metadata: {
        name: "test-pod",
        namespace: "default",
        resourceVersion: "1",
        selfLink: "/api/v1/namespaces/default/pods/test-pod",
        uid: "pod-uid",
      },
      spec: {
        containers: [
          {
            name: "main",
            resizePolicy: [
              {
                resourceName: "cpu",
                restartPolicy: "NotRequired",
              },
              {
                resourceName: "memory",
                restartPolicy: "RestartContainer",
              },
            ],
          },
        ],
      },
      status: {} as PodStatus,
    });

    render(<PodDetailsContainer pod={pod} container={pod.getContainersWithType()[0]} />);

    expect(screen.getByText("Resize Policy")).toBeInTheDocument();
    expect(screen.getByText("cpu=NotRequired")).toBeInTheDocument();
    expect(screen.getByText("memory=RestartContainer")).toBeInTheDocument();
  });

  describe("default container marker", () => {
    const renderContainer = (containerName: string) => {
      const di = getDiForUnitTesting();

      di.override(portForwardStoreInjectable, () => ({
        watch: () => disposer(),
      }));

      const render = renderFor(di);
      const pod = new Pod({
        apiVersion: "v1",
        kind: "Pod",
        metadata: {
          name: "test-pod",
          namespace: "default",
          resourceVersion: "1",
          selfLink: "/api/v1/namespaces/default/pods/test-pod",
          uid: "pod-uid",
          annotations: {
            "kubectl.kubernetes.io/default-container": "sidecar",
          },
        },
        spec: {
          containers: [{ name: "main" }, { name: "sidecar" }],
        },
        status: {} as PodStatus,
      });
      const container = pod.getContainersWithType().find(({ name }) => name === containerName);

      return render(<PodDetailsContainer pod={pod} container={container!} />);
    };

    it("marks the container named by the annotation", () => {
      const { container } = renderContainer("sidecar");

      expect(container.querySelector(".pod-container-title")).toHaveTextContent("sidecar (default)");
    });

    it("does not mark another container", () => {
      const { container } = renderContainer("main");

      expect(container.querySelector(".pod-container-title")).toHaveTextContent(/^main$/);
    });
  });

  describe("sidecars, restart policy, lifecycle hooks and stop signal", () => {
    const runningStatus = (name: string, extra: Partial<PodContainerStatus> = {}): PodContainerStatus => ({
      name,
      ready: true,
      restartCount: 0,
      image: "busybox",
      imageID: "",
      state: { running: { startedAt: "2026-12-17T00:00:00Z" } },
      ...extra,
    });

    const renderContainer = ({
      containers = [],
      initContainers = [],
      containerStatuses = [],
      initContainerStatuses = [],
      containerName,
    }: {
      containers?: Container[];
      initContainers?: Container[];
      containerStatuses?: PodContainerStatus[];
      initContainerStatuses?: PodContainerStatus[];
      containerName: string;
    }) => {
      const di = getDiForUnitTesting();

      di.override(portForwardStoreInjectable, () => ({
        watch: () => disposer(),
      }));

      const render = renderFor(di);
      const pod = new Pod({
        apiVersion: "v1",
        kind: "Pod",
        metadata: {
          name: "test-pod",
          namespace: "default",
          resourceVersion: "1",
          selfLink: "/api/v1/namespaces/default/pods/test-pod",
          uid: "pod-uid",
        },
        spec: { containers, initContainers },
        status: { containerStatuses, initContainerStatuses } as PodStatus,
      });
      const container = pod.getAllContainersWithType().find(({ name }) => name === containerName);

      return render(<PodDetailsContainer pod={pod} container={container!} />);
    };

    it("calls an init container with restartPolicy Always a sidecar", () => {
      const { container } = renderContainer({
        containers: [{ name: "main" }],
        initContainers: [{ name: "proxy", restartPolicy: "Always" }],
        initContainerStatuses: [runningStatus("proxy")],
        containerName: "proxy",
      });

      expect(container.querySelector(".status")).toHaveTextContent(/^running, sidecar, ready$/);
      expect(screen.queryByText("Restart Policy")).not.toBeInTheDocument();
    });

    it("calls a plain init container init", () => {
      const { container } = renderContainer({
        containers: [{ name: "main" }],
        initContainers: [{ name: "setup" }],
        initContainerStatuses: [runningStatus("setup")],
        containerName: "setup",
      });

      expect(container.querySelector(".status")).toHaveTextContent(/^running, init, ready$/);
    });

    it("shows the restart policy of a regular container", () => {
      renderContainer({
        containers: [{ name: "main", restartPolicy: "Never" }],
        containerName: "main",
      });

      expect(screen.getByText("Restart Policy")).toBeInTheDocument();
      expect(screen.getByText("Never")).toBeInTheDocument();
    });

    it("shows the lifecycle hooks and the stop signal", () => {
      renderContainer({
        containers: [
          {
            name: "main",
            lifecycle: {
              postStart: { exec: { command: ["sh", "-c", "echo started"] } },
              preStop: { sleep: { seconds: 5 } },
              stopSignal: "SIGUSR1",
            },
          },
        ],
        containerStatuses: [runningStatus("main", { stopSignal: "SIGUSR1" })],
        containerName: "main",
      });

      expect(screen.getByText("Post Start")).toBeInTheDocument();
      expect(screen.getByText("exec [sh -c echo started]")).toBeInTheDocument();
      expect(screen.getByText("Pre Stop")).toBeInTheDocument();
      expect(screen.getByText("sleep 5s")).toBeInTheDocument();
      expect(screen.getByText("Stop Signal")).toBeInTheDocument();
      expect(screen.getByText("SIGUSR1")).toBeInTheDocument();
    });

    it("shows the effective stop signal of the status when the spec sets none and it is not the default", () => {
      renderContainer({
        containers: [{ name: "main" }],
        containerStatuses: [runningStatus("main", { stopSignal: "SIGQUIT" })],
        containerName: "main",
      });

      expect(screen.getByText("Stop Signal")).toBeInTheDocument();
      expect(screen.getByText("SIGQUIT")).toBeInTheDocument();
    });

    it("hides the default effective stop signal when the spec sets none", () => {
      renderContainer({
        containers: [{ name: "main" }],
        containerStatuses: [runningStatus("main", { stopSignal: "SIGTERM" })],
        containerName: "main",
      });

      expect(screen.queryByText("Stop Signal")).not.toBeInTheDocument();
    });

    it("hides a stop signal of SIGTERM that the spec sets", () => {
      renderContainer({
        containers: [{ name: "main", lifecycle: { stopSignal: "SIGTERM" } }],
        containerStatuses: [runningStatus("main", { stopSignal: "SIGTERM" })],
        containerName: "main",
      });

      expect(screen.queryByText("Stop Signal")).not.toBeInTheDocument();
    });

    it("shows a stop signal of the spec when the status reports none", () => {
      renderContainer({
        containers: [{ name: "main", lifecycle: { stopSignal: "SIGUSR1" } }],
        containerStatuses: [runningStatus("main")],
        containerName: "main",
      });

      expect(screen.getByText("SIGUSR1")).toBeInTheDocument();
    });

    it("shows both stop signals when the effective one differs from the spec", () => {
      renderContainer({
        containers: [{ name: "main", lifecycle: { stopSignal: "SIGUSR1" } }],
        containerStatuses: [runningStatus("main", { stopSignal: "SIGTERM" })],
        containerName: "main",
      });

      expect(screen.getByText("SIGUSR1 (effective: SIGTERM)")).toBeInTheDocument();
    });

    it("hides every item of a container without any of them", () => {
      renderContainer({
        containers: [{ name: "main" }],
        containerStatuses: [runningStatus("main")],
        containerName: "main",
      });

      expect(screen.queryByText("Restart Policy")).not.toBeInTheDocument();
      expect(screen.queryByText("Post Start")).not.toBeInTheDocument();
      expect(screen.queryByText("Pre Stop")).not.toBeInTheDocument();
      expect(screen.queryByText("Stop Signal")).not.toBeInTheDocument();
    });
  });
});
