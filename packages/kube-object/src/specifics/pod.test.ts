/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import assert from "node:assert";
import { describe, expect, it } from "vitest";
import { Pod, type PodContainerStatus, type PodPhase, type TopologySpreadConstraint } from "./pod";

import type { Container } from "../types/container";

interface GetDummyPodOptions {
  running?: number;
  dead?: number;
  initRunning?: number;
  initDead?: number;
}

function getDummyPod(rawOpts: GetDummyPodOptions = {}): Pod {
  const { running = 0, dead = 0, initDead = 0, initRunning = 0 } = rawOpts;

  const containers: Container[] = [];
  const initContainers: Container[] = [];
  const containerStatuses: PodContainerStatus[] = [];
  const initContainerStatuses: PodContainerStatus[] = [];
  const pod = new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      uid: "1",
      name: "test",
      resourceVersion: "v1",
      namespace: "default",
      selfLink: "/api/v1/pods/default/test",
    },
    spec: {
      containers,
      initContainers,
      serviceAccount: "dummy",
      serviceAccountName: "dummy",
    },
    status: {
      phase: "Running",
      conditions: [],
      hostIP: "10.0.0.1",
      podIP: "10.0.0.1",
      startTime: "now",
      containerStatuses,
      initContainerStatuses,
    },
  });

  for (let i = 0; i < running; i += 1) {
    const name = `container_running_${i}`;

    containers.push({
      image: "dummy",
      imagePullPolicy: "Always",
      name,
    });
    containerStatuses.push({
      image: "dummy",
      imageID: "dummy",
      name,
      ready: true,
      restartCount: i,
      state: {
        running: {
          startedAt: "before",
        },
      },
    });
  }

  for (let i = 0; i < dead; i += 1) {
    const name = `container_dead_${i}`;

    containers.push({
      image: "dummy",
      imagePullPolicy: "Always",
      name,
    });
    containerStatuses.push({
      image: "dummy",
      imageID: "dummy",
      name,
      ready: false,
      restartCount: i,
      state: {
        terminated: {
          startedAt: "before",
          exitCode: i + 1,
          finishedAt: "later",
          reason: `reason_${i}`,
        },
      },
    });
  }

  for (let i = 0; i < initRunning; i += 1) {
    const name = `container_init-running_${i}`;

    initContainers.push({
      image: "dummy",
      imagePullPolicy: "Always",
      name,
    });
    initContainerStatuses.push({
      image: "dummy",
      imageID: "dummy",
      name,
      ready: true,
      restartCount: i,
      state: {
        running: {
          startedAt: "before",
        },
      },
    });
  }

  for (let i = 0; i < initDead; i += 1) {
    const name = `container_init-dead_${i}`;

    initContainers.push({
      image: "dummy",
      imagePullPolicy: "Always",
      name,
    });
    initContainerStatuses.push({
      image: "dummy",
      imageID: "dummy",
      name,
      ready: false,
      restartCount: i,
      state: {
        terminated: {
          startedAt: "before",
          exitCode: i + 1,
          finishedAt: "later",
          reason: `reason_${i}`,
        },
      },
    });
  }

  return pod;
}

describe("Pods", () => {
  const podTests = [];

  for (let r = 0; r < 3; r += 1) {
    for (let d = 0; d < 3; d += 1) {
      for (let ir = 0; ir < 3; ir += 1) {
        for (let id = 0; id < 3; id += 1) {
          podTests.push([r, d, ir, id]);
        }
      }
    }
  }

  describe.each(podTests)(
    "for [%d running, %d dead] & initial [%d running, %d dead]",
    (running, dead, initRunning, initDead) => {
      const pod = getDummyPod({ running, dead, initRunning, initDead });

      function getNamedContainer(name: string) {
        return {
          image: "dummy",
          imagePullPolicy: "Always",
          name,
        };
      }

      it("getRunningContainers should return only running and init running", () => {
        const res = [
          ...Array.from(new Array(running), (val, index) => getNamedContainer(`container_running_${index}`)),
          ...Array.from(new Array(initRunning), (val, index) => getNamedContainer(`container_init-running_${index}`)),
        ];

        expect(pod.getRunningContainers()).toStrictEqual(res);
      });

      it("getAllContainers should return all containers", () => {
        const res = [
          ...Array.from(new Array(running), (val, index) => getNamedContainer(`container_running_${index}`)),
          ...Array.from(new Array(dead), (val, index) => getNamedContainer(`container_dead_${index}`)),
          ...Array.from(new Array(initRunning), (val, index) => getNamedContainer(`container_init-running_${index}`)),
          ...Array.from(new Array(initDead), (val, index) => getNamedContainer(`container_init-dead_${index}`)),
        ];

        expect(pod.getAllContainers()).toStrictEqual(res);
      });

      it("getRestartsCount should return total restart counts", () => {
        function sum(len: number): number {
          let res = 0;

          for (let i = 0; i < len; i += 1) {
            res += i;
          }

          return res;
        }

        expect(pod.getRestartsCount()).toStrictEqual(sum(running) + sum(dead));
      });

      it("hasIssues should return true if a regular container terminated unsuccessfully", () => {
        expect(pod.hasIssues()).toStrictEqual(dead > 0);
      });
    },
  );

  describe("getSelectedNodeOs", () => {
    it("should return stable", () => {
      const pod = getDummyPod();

      pod.spec.nodeSelector = {
        "kubernetes.io/os": "foobar",
      };

      expect(pod.getSelectedNodeOs()).toStrictEqual("foobar");
    });

    it("should return beta", () => {
      const pod = getDummyPod();

      pod.spec.nodeSelector = {
        "beta.kubernetes.io/os": "foobar1",
      };

      expect(pod.getSelectedNodeOs()).toStrictEqual("foobar1");
    });

    it("should return stable over beta", () => {
      const pod = getDummyPod();

      pod.spec.nodeSelector = {
        "kubernetes.io/os": "foobar2",
        "beta.kubernetes.io/os": "foobar3",
      };

      expect(pod.getSelectedNodeOs()).toStrictEqual("foobar2");
    });

    it("should return undefined if none set", () => {
      const pod = getDummyPod();

      expect(pod.getSelectedNodeOs()).toStrictEqual(undefined);
    });
  });

  describe("hasIssues", () => {
    it("should return false if only the Ready condition is false", () => {
      const pod = getDummyPod({ running: 1 });

      pod.status?.conditions.push({
        type: "Ready",
        status: "foobar",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return false if the only unready containers completed successfully", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.conditions.push({
        type: "Ready",
        status: "False",
        reason: "ContainersNotReady",
        message: "containers with unready status: [step-git-clone, step-build-go-binaries]",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });

      pod.spec.containers?.push(
        {
          image: "dummy",
          imagePullPolicy: "Always",
          name: "step-git-clone",
        },
        {
          image: "dummy",
          imagePullPolicy: "Always",
          name: "step-build-go-binaries",
        },
      );
      pod.status.containerStatuses?.push(
        {
          image: "dummy",
          imageID: "dummy",
          name: "step-git-clone",
          ready: false,
          restartCount: 0,
          state: {
            terminated: {
              exitCode: 0,
              finishedAt: "later",
              reason: "Completed",
              startedAt: "before",
            },
          },
        },
        {
          image: "dummy",
          imageID: "dummy",
          name: "step-build-go-binaries",
          ready: false,
          restartCount: 0,
          state: {
            terminated: {
              exitCode: 0,
              finishedAt: "later",
              reason: "Completed",
              startedAt: "before",
            },
          },
        },
      );

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return true if a running pod has an unready container", () => {
      const pod = getDummyPod({ running: 1 });
      const firstStatus = pod.status?.containerStatuses?.[0];

      assert(pod.status);
      assert(firstStatus);

      pod.status.phase = "Running";
      pod.status.conditions.push({
        type: "Ready",
        status: "False",
        reason: "ContainersNotReady",
        message: "containers with unready status: [container_running_0]",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });
      firstStatus.ready = false;

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if a running pod has a readiness gate that is not ready", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Running";
      pod.spec.readinessGates = [{ conditionType: "example.com/ready" }];
      pod.status.conditions.push({
        type: "Ready",
        status: "False",
        reason: "ReadinessGatesNotReady",
        message: 'the status of pod readiness gate "example.com/ready" is not "True", but False',
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if a restartable init container is not ready", () => {
      const pod = getDummyPod({ running: 1, initRunning: 1 });
      const firstInitContainer = pod.spec.initContainers?.[0];
      const firstInitStatus = pod.status?.initContainerStatuses?.[0];

      assert(firstInitContainer);
      assert(firstInitStatus);

      firstInitContainer.restartPolicy = "Always";
      firstInitStatus.ready = false;

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return false if a restartable init container completed successfully", () => {
      const pod = getDummyPod({ running: 1, initRunning: 1 });
      const firstInitContainer = pod.spec.initContainers?.[0];
      const firstInitStatus = pod.status?.initContainerStatuses?.[0];

      assert(firstInitContainer);
      assert(firstInitStatus);

      firstInitContainer.restartPolicy = "Always";
      firstInitStatus.ready = false;
      firstInitStatus.state = {
        terminated: {
          exitCode: 0,
          finishedAt: "later",
          reason: "Completed",
          startedAt: "before",
        },
      };

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return true if a readiness gate fails even when unready containers completed successfully", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.spec.readinessGates = [{ conditionType: "example.com/ready" }];
      pod.status.conditions.push(
        {
          type: "Ready",
          status: "False",
          reason: "ContainersNotReady",
          message: "containers with unready status: [step-git-clone]",
          lastProbeTime: 1,
          lastTransitionTime: "longer ago",
        },
        {
          type: "example.com/ready",
          status: "False",
          lastProbeTime: 1,
          lastTransitionTime: "longer ago",
        },
      );
      pod.spec.containers?.push({
        image: "dummy",
        imagePullPolicy: "Always",
        name: "step-git-clone",
      });
      pod.status.containerStatuses?.push({
        image: "dummy",
        imageID: "dummy",
        name: "step-git-clone",
        ready: false,
        restartCount: 0,
        state: {
          terminated: {
            exitCode: 0,
            finishedAt: "later",
            reason: "Completed",
            startedAt: "before",
          },
        },
      });

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if a regular container status is missing", () => {
      const pod = getDummyPod({ running: 1 });

      pod.status?.conditions.push({
        type: "Ready",
        status: "False",
        reason: "ContainersNotReady",
        message: "containers with unknown status: [missing-status]",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });
      pod.spec.containers?.push({
        image: "dummy",
        imagePullPolicy: "Always",
        name: "missing-status",
      });

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return false if a condition is non-ready", () => {
      const pod = getDummyPod({ running: 1 });

      pod.status?.conditions.push({
        type: "dummy",
        status: "foobar",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return true if a current container is in a crash loop back off", () => {
      const pod = getDummyPod({ running: 1 });
      const firstStatus = pod.status?.containerStatuses?.[0];

      assert(firstStatus);

      firstStatus.state = {
        waiting: {
          reason: "CrashLoopBackOff",
          message: "too much foobar",
        },
      };

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if an ephemeral container is in a crash loop back off", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.ephemeralContainerStatuses = [
        {
          image: "dummy",
          imageID: "dummy",
          name: "debugger",
          ready: false,
          restartCount: 0,
          state: {
            waiting: {
              reason: "CrashLoopBackOff",
              message: "too much foobar",
            },
          },
        },
      ];

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if an ephemeral container is in a crash loop back off even when containers are ready", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.conditions.push({
        type: "ContainersReady",
        status: "True",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });
      pod.status.ephemeralContainerStatuses = [
        {
          image: "dummy",
          imageID: "dummy",
          name: "debugger",
          ready: false,
          restartCount: 0,
          state: {
            waiting: {
              reason: "CrashLoopBackOff",
              message: "too much foobar",
            },
          },
        },
      ];

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return false if containers and pod readiness conditions are true", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.spec.readinessGates = [{ conditionType: "example.com/ready" }];
      pod.status.conditions.push(
        {
          type: "ContainersReady",
          status: "True",
          lastProbeTime: 1,
          lastTransitionTime: "longer ago",
        },
        {
          type: "Ready",
          status: "True",
          lastProbeTime: 1,
          lastTransitionTime: "longer ago",
        },
      );

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return true if a current phase failed", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Failed";

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if a current phase is pending", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Pending";

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return true if a current phase is unknown", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Unknown";

      expect(pod.hasIssues()).toStrictEqual(true);
    });

    it("should return false if a current phase is running", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Running";

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return false if a current phase succeeded", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Succeeded";

      expect(pod.hasIssues()).toStrictEqual(false);
    });

    it("should return false if a succeeded pod has a readiness gate that is not ready", () => {
      const pod = getDummyPod({ running: 1 });

      assert(pod.status);

      pod.status.phase = "Succeeded";
      pod.spec.readinessGates = [{ conditionType: "example.com/ready" }];
      pod.status.conditions.push({
        type: "example.com/ready",
        status: "False",
        lastProbeTime: 1,
        lastTransitionTime: "longer ago",
      });

      expect(pod.hasIssues()).toStrictEqual(false);
    });
  });

  describe("probes and lifecycle hooks", () => {
    const thresholds = ["delay=0s", "timeout=1s", "period=10s", "#success=1", "#failure=3"];
    const probeSettings = { timeoutSeconds: 1, periodSeconds: 10, successThreshold: 1, failureThreshold: 3 };

    it("lists a gRPC probe with its port, service and mode", () => {
      const pod = getDummyPod();
      const container: Container = {
        name: "main",
        livenessProbe: { ...probeSettings, grpc: { port: 9000, service: "health", mode: "TLS" } },
      };

      expect(pod.getLivenessProbe(container)).toStrictEqual([
        "grpc :9000",
        "service=health",
        "mode=TLS",
        ...thresholds,
      ]);
    });

    it("lists a gRPC probe without a service or a mode by its port", () => {
      const pod = getDummyPod();
      const container: Container = {
        name: "main",
        readinessProbe: { ...probeSettings, grpc: { port: 9000, service: "" } },
      };

      expect(pod.getReadinessProbe(container)).toStrictEqual(["grpc :9000", ...thresholds]);
    });

    it("lists the HTTP, exec and TCP probes as before", () => {
      const pod = getDummyPod();
      const container: Container = {
        name: "main",
        ports: [{ name: "http", containerPort: 8080 }],
        livenessProbe: { ...probeSettings, httpGet: { path: "/healthz", port: "http" } },
        readinessProbe: { ...probeSettings, exec: { command: ["cat", "/tmp/ready"] } },
        startupProbe: { ...probeSettings, tcpSocket: { port: 8080 } },
      };

      expect(pod.getLivenessProbe(container)).toStrictEqual(["http-get", "http://:8080/healthz", ...thresholds]);
      expect(pod.getReadinessProbe(container)).toStrictEqual(["exec [cat /tmp/ready]", ...thresholds]);
      expect(pod.getStartupProbe(container)).toStrictEqual(["tcp-socket :8080", ...thresholds]);
    });

    it("lists the actions of the postStart and preStop hooks", () => {
      const pod = getDummyPod();
      const container: Container = {
        name: "main",
        ports: [{ name: "http", containerPort: 8080 }],
        lifecycle: {
          postStart: { exec: { command: ["sh", "-c", "echo started"] } },
          preStop: { sleep: { seconds: 5 } },
        },
      };

      expect(pod.getPostStartHook(container)).toStrictEqual(["exec [sh -c echo started]"]);
      expect(pod.getPreStopHook(container)).toStrictEqual(["sleep 5s"]);

      container.lifecycle = {
        postStart: { httpGet: { path: "/started", port: "http" } },
        preStop: { tcpSocket: { port: 8080 } },
      };

      expect(pod.getPostStartHook(container)).toStrictEqual(["http-get", "http://:8080/started"]);
      expect(pod.getPreStopHook(container)).toStrictEqual(["tcp-socket :8080"]);
    });

    it("returns no items for a container without hooks", () => {
      const pod = getDummyPod();
      const container: Container = { name: "main", lifecycle: { stopSignal: "SIGUSR1" } };

      expect(pod.getPostStartHook(container)).toStrictEqual([]);
      expect(pod.getPreStopHook(container)).toStrictEqual([]);
      expect(pod.getPostStartHook({ name: "bare" })).toStrictEqual([]);
    });
  });

  describe("scheduling", () => {
    it("returns the topology spread constraints and scheduling gates of the spec", () => {
      const pod = getDummyPod();
      const constraints: TopologySpreadConstraint[] = [
        {
          maxSkew: 1,
          topologyKey: "topology.kubernetes.io/zone",
          whenUnsatisfiable: "DoNotSchedule",
          labelSelector: { matchLabels: { app: "web" } },
          minDomains: 2,
          nodeAffinityPolicy: "Ignore",
          nodeTaintsPolicy: "Honor",
          matchLabelKeys: ["pod-template-hash"],
        },
        { maxSkew: 2, topologyKey: "kubernetes.io/hostname", whenUnsatisfiable: "ScheduleAnyway" },
      ];

      pod.spec.topologySpreadConstraints = constraints;
      pod.spec.schedulingGates = [{ name: "example.com/quota" }];

      expect(pod.getTopologySpreadConstraints()).toStrictEqual(constraints);
      expect(pod.getSchedulingGates()).toStrictEqual([{ name: "example.com/quota" }]);
    });

    it("returns no constraints and no gates for a spec without them", () => {
      const pod = getDummyPod();

      expect(pod.getTopologySpreadConstraints()).toStrictEqual([]);
      expect(pod.getSchedulingGates()).toStrictEqual([]);
    });
  });

  describe("resources in the status", () => {
    it("keeps the resources the node allocated and applied to the Pod and its containers", () => {
      const pod = getDummyPod({ running: 1 });

      pod.status!.allocatedResources = { cpu: "100m", memory: "64Mi" };
      pod.status!.resources = { requests: { cpu: "100m" }, limits: { cpu: "200m" } };
      pod.status!.containerStatuses![0].allocatedResources = { cpu: "100m" };
      pod.status!.containerStatuses![0].resources = { requests: { cpu: "100m" }, limits: { cpu: "200m" } };

      const [status] = pod.getContainerStatuses();

      expect(pod.status?.allocatedResources).toStrictEqual({ cpu: "100m", memory: "64Mi" });
      expect(pod.status?.resources).toStrictEqual({ requests: { cpu: "100m" }, limits: { cpu: "200m" } });
      expect(status.allocatedResources).toStrictEqual({ cpu: "100m" });
      expect(status.resources).toStrictEqual({ requests: { cpu: "100m" }, limits: { cpu: "200m" } });
    });

    it("returns the resize conditions that are true", () => {
      const pod = getDummyPod();

      pod.status!.conditions = [
        { type: "Ready", status: "True" },
        {
          type: "PodResizePending",
          status: "True",
          reason: "Deferred",
          message: "Node didn't have enough resource: cpu",
        },
        { type: "PodResizeInProgress", status: "False" },
      ];

      expect(pod.getResizeConditions()).toStrictEqual([
        {
          type: "PodResizePending",
          status: "True",
          reason: "Deferred",
          message: "Node didn't have enough resource: cpu",
        },
      ]);
    });

    it("returns no resize conditions for a Pod that is not being resized", () => {
      expect(getDummyPod().getResizeConditions()).toStrictEqual([]);
    });
  });

  describe("getStatusMessage", () => {
    const status = (name: string, state: PodContainerStatus["state"], ready = false): PodContainerStatus => ({
      name,
      state,
      ready,
      restartCount: 0,
      image: "dummy",
      imageID: "dummy",
    });

    const podWith = ({
      phase = "Running",
      initContainers = [],
      initContainerStatuses = [],
      containerStatuses = [],
      ready = false,
    }: {
      phase?: PodPhase;
      initContainers?: Container[];
      initContainerStatuses?: PodContainerStatus[];
      containerStatuses?: PodContainerStatus[];
      ready?: boolean;
    }) => {
      const pod = getDummyPod();

      assert(pod.status);
      pod.status.phase = phase;
      pod.status.conditions = [{ type: "Ready", status: ready ? "True" : "False", lastTransitionTime: "" }];
      pod.spec.initContainers = initContainers;
      pod.status.initContainerStatuses = initContainerStatuses;
      pod.status.containerStatuses = containerStatuses;

      return pod;
    };

    it("shows the phase when no container waits or has terminated", () => {
      const pod = podWith({ containerStatuses: [status("app", { running: { startedAt: "now" } })] });

      expect(pod.getStatusMessage()).toBe("Running");
    });

    it("shows why a container waits", () => {
      const pod = podWith({
        containerStatuses: [
          status("app", { running: { startedAt: "now" } }),
          status("sidecar", { waiting: { reason: "CrashLoopBackOff", message: "back-off 5m0s" } }),
        ],
      });

      expect(pod.getStatusMessage()).toBe("CrashLoopBackOff");
    });

    it("shows why a container terminated", () => {
      const pod = podWith({
        phase: "Failed",
        containerStatuses: [
          status("app", { terminated: { reason: "OOMKilled", exitCode: 137, startedAt: "then", finishedAt: "now" } }),
        ],
      });

      expect(pod.getStatusMessage()).toBe("OOMKilled");
    });

    it("shows the signal or exit code of a container that terminated without a reason", () => {
      const signalled = podWith({
        phase: "Failed",
        containerStatuses: [
          status("app", { terminated: { reason: "", signal: 9, exitCode: 137, startedAt: "", finishedAt: "" } }),
        ],
      });
      const exited = podWith({
        phase: "Failed",
        containerStatuses: [status("app", { terminated: { reason: "", exitCode: 2, startedAt: "", finishedAt: "" } })],
      });

      expect(signalled.getStatusMessage()).toBe("Signal:9");
      expect(exited.getStatusMessage()).toBe("ExitCode:2");
    });

    describe("when one of its containers completed", () => {
      const completed = status("job", {
        terminated: { reason: "Completed", exitCode: 0, startedAt: "", finishedAt: "" },
      });

      it("keeps a ready pod running while another container runs and is ready", () => {
        const pod = podWith({
          ready: true,
          containerStatuses: [completed, status("app", { running: { startedAt: "now" } }, true)],
        });

        expect(pod.getStatusMessage()).toBe("Running");
      });

      it("shows a pod that is not ready as such while another container runs and is ready", () => {
        const pod = podWith({
          containerStatuses: [completed, status("app", { running: { startedAt: "now" } }, true)],
        });

        expect(pod.getStatusMessage()).toBe("NotReady");
      });

      it("shows why another container failed", () => {
        const pod = podWith({
          phase: "Failed",
          containerStatuses: [
            completed,
            status("app", { terminated: { reason: "Error", exitCode: 1, startedAt: "", finishedAt: "" } }),
          ],
        });

        expect(pod.getStatusMessage()).toBe("Error");
      });

      it("shows the pod completed while another container runs but is not ready", () => {
        const pod = podWith({
          containerStatuses: [completed, status("app", { running: { startedAt: "now" } })],
        });

        expect(pod.getStatusMessage()).toBe("Completed");
      });
    });

    it("shows how many init containers completed while they run", () => {
      const pod = podWith({
        phase: "Pending",
        initContainers: [
          { name: "migrate", image: "dummy" },
          { name: "seed", image: "dummy" },
        ],
        initContainerStatuses: [
          status("migrate", { terminated: { reason: "Completed", exitCode: 0, startedAt: "", finishedAt: "" } }),
          status("seed", { running: { startedAt: "now" } }),
        ],
        containerStatuses: [status("app", { waiting: { reason: "PodInitializing", message: "" } })],
      });

      expect(pod.getStatusMessage()).toBe("Init:1/2");
    });

    it("shows why an init container fails", () => {
      const pod = podWith({
        phase: "Pending",
        initContainers: [{ name: "migrate", image: "dummy" }],
        initContainerStatuses: [status("migrate", { waiting: { reason: "CrashLoopBackOff", message: "" } })],
      });

      expect(pod.getStatusMessage()).toBe("Init:CrashLoopBackOff");
    });

    it("skips a started sidecar init container", () => {
      const pod = podWith({
        initContainers: [{ name: "proxy", image: "dummy", restartPolicy: "Always" }],
        initContainerStatuses: [status("proxy", { running: { startedAt: "now" } })],
        containerStatuses: [status("app", { running: { startedAt: "now" } })],
      });

      expect(pod.getStatusMessage()).toBe("Running");
    });
  });
});
