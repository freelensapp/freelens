/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./pod-details-container.scss";

import { podDetailsContainerMetricsInjectionToken } from "@freelensapp/metrics";
import { cssNames, isDefined } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { ClusterMetricsResourceType } from "../../../common/cluster-types";
import enabledMetricsInjectable from "../../api/catalog/entity/metrics-enabled.injectable";
import portForwardStoreInjectable from "../../port-forward/port-forward-store/port-forward-store.injectable";
import { Badge } from "../badge";
import { findOptimalDefaultContainerOfPod } from "../dock/logs/default-container-helper";
import { DrawerItem } from "../drawer";
import { DurationAbsoluteTimestamp } from "../events";
import { ImageReference } from "../image-reference";
import { StatusBrick } from "../status-brick";
import { containerStatusClassName } from "./container-status-class-name";
import { ContainerEnvironment } from "./pod-container-env";
import { PodContainerPort } from "./pod-container-port";
import { PodDetailsResources } from "./pod-details-resources";

import type {
  ContainerStateTerminated,
  ContainerWithType,
  EphemeralContainerWithType,
  Pod,
  PodContainerStatus,
} from "@freelensapp/kube-object";
import type { PodDetailsContainerMetricsComponent } from "@freelensapp/metrics";

import type { IComputedValue } from "mobx";

import type { PortForwardStore } from "../../port-forward";

export interface PodDetailsContainerProps {
  pod: Pod;
  container: ContainerWithType | EphemeralContainerWithType;
  children?: React.ReactNode;
}

interface Dependencies {
  portForwardStore: PortForwardStore;
  containerMetricsVisible: IComputedValue<boolean>;
  containerMetrics: PodDetailsContainerMetricsComponent[];
}

function describeTermination({ reason, exitCode, signal }: ContainerStateTerminated): string {
  const code = signal ? `exit code: ${exitCode}, signal: ${signal}` : `exit code: ${exitCode}`;

  return `${reason || "Terminated"} (${code})`;
}

@observer
class NonInjectedPodDetailsContainer extends React.Component<PodDetailsContainerProps & Dependencies> {
  private readonly disposers: (() => void)[] = [];

  componentDidMount() {
    this.disposers.push(this.props.portForwardStore.watch());
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  renderStatus(container: ContainerWithType | EphemeralContainerWithType, status?: PodContainerStatus) {
    const state = status ? Object.keys(status?.state ?? {})[0] : "unknown";
    const { waiting, terminated } = status?.state ?? {};
    const reason = waiting?.reason || (terminated && describeTermination(terminated));
    const message = waiting?.message || terminated?.message;

    return (
      <>
        <span className={cssNames("status", containerStatusClassName(container, status))}>
          {state}
          {container.type === "initContainers" ? (container.restartPolicy === "Always" ? ", sidecar" : ", init") : ""}
          {container.type === "ephemeralContainers" ? ", ephemeral" : ""}
          {status?.restartCount ? ", restarted" : ""}
          {status?.ready ? ", ready" : ""}
          {reason ? ` - ${reason}` : ""}
        </span>
        {message && <span className="status-message">{message}</span>}
      </>
    );
  }

  renderLastState(lastState: string, status: PodContainerStatus | null | undefined) {
    const { lastState: lastContainerState = {} } = status ?? {};
    const { terminated } = lastContainerState;

    if (terminated) {
      return (
        <span>
          {lastState}
          <br />
          {`Reason: ${describeTermination(terminated)}`}
          <br />
          {"Started: "}
          {<DurationAbsoluteTimestamp timestamp={terminated.startedAt} />}
          <br />
          {"Finished: "}
          {<DurationAbsoluteTimestamp timestamp={terminated.finishedAt} />}
          <br />
          {terminated.message && <span className="status-message">{terminated.message}</span>}
        </span>
      );
    }

    return null;
  }

  renderStopSignal(specSignal: string | undefined, status: PodContainerStatus | undefined) {
    const effectiveSignal = status?.stopSignal;

    if (specSignal && effectiveSignal && specSignal !== effectiveSignal) {
      return `${specSignal} (effective: ${effectiveSignal})`;
    }

    const signal = specSignal ?? effectiveSignal;

    // The status reports the effective signal of every container, and SIGTERM is what a container
    // gets without any setting, so showing it says nothing about the container.
    return signal === "SIGTERM" ? undefined : signal;
  }

  render() {
    const { pod, container, containerMetricsVisible, containerMetrics } = this.props;

    if (!pod || !container) return null;
    const {
      name,
      image,
      imagePullPolicy,
      ports,
      volumeMounts,
      command,
      args,
      resources,
      resizePolicy,
      restartPolicy,
      lifecycle,
    } = container;
    const id = `pod-container-id-${pod}-${name}`;
    const targetContainerName = "targetContainerName" in container ? container.targetContainerName : undefined;
    const status = pod.getContainerStatuses().find((status) => status.name === container.name);
    const lastState = status ? Object.keys(status?.lastState ?? {})[0] : "";
    const imageId = status ? status.imageID : "";
    const liveness = pod.getLivenessProbe(container);
    const readiness = pod.getReadinessProbe(container);
    const startup = pod.getStartupProbe(container);
    const postStart = pod.getPostStartHook(container);
    const preStop = pod.getPreStopHook(container);
    const stopSignal = this.renderStopSignal(lifecycle?.stopSignal, status);
    const containersType = container.type;
    const isMetricVisible = containerMetricsVisible.get();
    // Only native sidecars (init containers with restartPolicy: Always) keep running after the pod starts,
    // so only they have meaningful charts; plain init containers run once and end.
    const isSidecar = containersType === "initContainers" && restartPolicy === "Always";
    const showMetrics = isMetricVisible && (containersType === "containers" || isSidecar);
    const isDefaultContainer = findOptimalDefaultContainerOfPod(pod)?.name === name;

    return (
      <div className="PodDetailsContainer">
        <div className="pod-container-title" id={id}>
          <StatusBrick className={containerStatusClassName(container, status)} />
          {name}
          {isDefaultContainer && <span className="text-secondary font-normal">{" (default)"}</span>}
        </div>
        {this.props.children}
        {showMetrics && (
          <>
            {containerMetrics.map((ContainerMetrics) => (
              <ContainerMetrics.Component key={ContainerMetrics.id} container={container} pod={pod} />
            ))}
          </>
        )}
        {targetContainerName && (
          <DrawerItem name="Target Container">
            <a href={`#pod-container-id-${pod.getName()}-${targetContainerName}`}>{targetContainerName}</a>
          </DrawerItem>
        )}
        {status && <DrawerItem name="Status">{this.renderStatus(container, status)}</DrawerItem>}
        {status?.restartCount ? <DrawerItem name="Restarts">{status.restartCount}</DrawerItem> : null}
        {lastState && <DrawerItem name="Last Status">{this.renderLastState(lastState, status)}</DrawerItem>}
        <DrawerItem name="Image">{image && <ImageReference reference={image} digest={imageId} />}</DrawerItem>
        {imagePullPolicy && imagePullPolicy !== "IfNotPresent" && (
          <DrawerItem name="ImagePullPolicy">{imagePullPolicy}</DrawerItem>
        )}
        {containersType === "containers" && restartPolicy && (
          <DrawerItem name="Restart Policy">{restartPolicy}</DrawerItem>
        )}
        {ports && ports.length > 0 && (
          <DrawerItem name="Ports">
            {ports.filter(isDefined).map((port) => (
              <PodContainerPort
                pod={pod}
                port={port}
                key={`${container.name}-port-${port.containerPort}-${port.protocol}`}
              />
            ))}
          </DrawerItem>
        )}
        {<ContainerEnvironment pod={pod} container={container} namespace={pod.getNs()} />}
        {volumeMounts && volumeMounts.length > 0 && (
          <DrawerItem name="Mounts">
            {volumeMounts.map((mount) => {
              const { name, mountPath, readOnly } = mount;

              return (
                <React.Fragment key={name + mountPath}>
                  <span className="mount-path">{mountPath}</span>
                  <span className="mount-from">{`from ${name} (${readOnly ? "ro" : "rw"})`}</span>
                </React.Fragment>
              );
            })}
          </DrawerItem>
        )}
        {liveness.length > 0 && (
          <DrawerItem name="Liveness" labelsOnly>
            {liveness.map((value, index) => (
              <Badge key={index} label={value} />
            ))}
          </DrawerItem>
        )}
        {readiness.length > 0 && (
          <DrawerItem name="Readiness" labelsOnly>
            {readiness.map((value, index) => (
              <Badge key={index} label={value} />
            ))}
          </DrawerItem>
        )}
        {startup.length > 0 && (
          <DrawerItem name="Startup" labelsOnly>
            {startup.map((value, index) => (
              <Badge key={index} label={value} />
            ))}
          </DrawerItem>
        )}
        {postStart.length > 0 && (
          <DrawerItem name="Post Start" labelsOnly>
            {postStart.map((value, index) => (
              <Badge key={index} label={value} />
            ))}
          </DrawerItem>
        )}
        {preStop.length > 0 && (
          <DrawerItem name="Pre Stop" labelsOnly>
            {preStop.map((value, index) => (
              <Badge key={index} label={value} />
            ))}
          </DrawerItem>
        )}
        {stopSignal && <DrawerItem name="Stop Signal">{stopSignal}</DrawerItem>}
        {command && <DrawerItem name="Command">{command.join(" ")}</DrawerItem>}

        {args && <DrawerItem name="Arguments">{args.join(" ")}</DrawerItem>}

        <PodDetailsResources spec={resources} applied={status?.resources} allocated={status?.allocatedResources} />
        {resizePolicy && resizePolicy.length > 0 && (
          <DrawerItem name="Resize Policy" labelsOnly>
            {resizePolicy.map(({ resourceName, restartPolicy }, index) => (
              <Badge key={`${resourceName}-${restartPolicy}-${index}`} label={`${resourceName}=${restartPolicy}`} />
            ))}
          </DrawerItem>
        )}
      </div>
    );
  }
}

export const PodDetailsContainer = withInjectables<Dependencies, PodDetailsContainerProps>(
  NonInjectedPodDetailsContainer,
  {
    getProps: (di, props) => ({
      ...props,
      portForwardStore: di.inject(portForwardStoreInjectable),
      containerMetricsVisible: di.inject(enabledMetricsInjectable, ClusterMetricsResourceType.Container),
      containerMetrics: di.injectMany(podDetailsContainerMetricsInjectionToken),
    }),
  },
);
