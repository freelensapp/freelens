/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./pod-details-list.scss";

import { Spinner } from "@freelensapp/spinner";
import { bytesToUnits, cssNames, interval, prevDefault } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import autoBindReact from "auto-bind/react";
import { kebabCase } from "es-toolkit";
import { untracked } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import { Badge } from "../badge";
import { DrawerTitle } from "../drawer";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import { LinkToNamespace, LinkToNode, LinkToPod } from "../kube-object-link";
import { LineProgress } from "../line-progress";
import { Table, TableCell, TableHead, TableRow } from "../table";
import { detailsTableRows, detailsTableVirtualHeight } from "../table/details-table-rows";
import { WithTooltip } from "../with-tooltip";
import { PodPortsCell } from "./pod-ports-cell";
import podStoreInjectable from "./store.injectable";

import type { KubeObject, Pod } from "@freelensapp/kube-object";

import type { ShowDetails } from "../kube-detail-params/show-details.injectable";
import type { PodStore } from "./store";

enum sortBy {
  name = "name",
  node = "node",
  namespace = "namespace",
  cpu = "cpu",
  memory = "memory",
}

export interface PodDetailsListProps {
  pods: Pod[];
  owner: KubeObject;
  maxCpu?: number;
  maxMemory?: number;
}

interface Dependencies {
  podStore: PodStore;
  showDetails: ShowDetails;
}

@observer
class NonInjectedPodDetailsList extends React.Component<PodDetailsListProps & Dependencies> {
  constructor(props: PodDetailsListProps & Dependencies) {
    super(props);
    autoBindReact(this);
  }

  private metricsWatcher = interval(120, () => {
    this.props.podStore.loadKubeMetrics(this.props.owner.getNs());
  });

  componentDidMount() {
    this.metricsWatcher.start(true);
  }

  componentDidUpdate(prevProps: PodDetailsListProps & Dependencies) {
    // Restart the metrics watcher when the owner prop changes. Previously a
    // reaction on this.props.owner did this; mobx-react 9 no longer makes
    // this.props observable, so react to the prop change in the lifecycle instead.
    if (prevProps.owner !== this.props.owner) {
      this.metricsWatcher.restart(true);
    }
  }

  componentWillUnmount() {
    this.metricsWatcher.stop();
  }

  renderCpuUsage(id: string, usage: number) {
    // Invoked by getTableRow from Table/VirtualList's render reaction, so
    // read this.props untracked to avoid mobx-react 9's foreign-derivation guard.
    const { maxCpu } = untracked(() => this.props);

    if (Number.isNaN(usage)) return "N/A";

    const value = usage.toFixed(3);

    if (!maxCpu) {
      if (parseFloat(value) === 0) return 0;

      return value;
    }

    const tooltip = (
      <p>
        {`CPU: ${Math.ceil((usage * 100) / maxCpu)}%`}
        <br />
        {usage.toFixed(3)}
      </p>
    );

    return <LineProgress max={maxCpu} value={usage} tooltip={parseFloat(value) !== 0 ? tooltip : null} />;
  }

  renderMemoryUsage(id: string, usage: number) {
    // Invoked by getTableRow from Table/VirtualList's render reaction, so
    // read this.props untracked to avoid mobx-react 9's foreign-derivation guard.
    const { maxMemory } = untracked(() => this.props);

    if (Number.isNaN(usage)) return "N/A";

    if (!maxMemory) return usage ? bytesToUnits(usage) : 0;

    const tooltip = (
      <p>
        {`Memory: ${Math.ceil((usage * 100) / maxMemory)}%`}
        <br />
        {bytesToUnits(usage, { precision: 3 })}
      </p>
    );

    return <LineProgress max={maxMemory} value={usage} tooltip={usage != 0 ? tooltip : null} />;
  }

  getTableRow(uid: string) {
    // getTableRow is invoked by Table/VirtualList from *their* render
    // reaction, so reading this.props directly trips mobx-react 9's
    // foreign-derivation guard. Read props untracked; the podStore metric
    // reads below stay tracked so live CPU/memory updates still work.
    const { pods, owner, podStore, showDetails } = untracked(() => this.props);
    const pod = pods.find((pod) => pod.getId() == uid);

    const hideNode = owner.kind === "Node";
    const linkToPod = owner.kind !== "Pod";

    if (!pod) {
      return;
    }

    const metrics = podStore.getPodKubeMetrics(pod);

    return (
      <TableRow key={pod.getId()} sortItem={pod} nowrap onClick={prevDefault(() => showDetails(pod.selfLink, false))}>
        <TableCell className="name">
          {linkToPod ? (
            <Badge flat>
              <LinkToPod name={pod.getName()} namespace={pod.getNs()} />
            </Badge>
          ) : (
            <WithTooltip>{pod.getName()}</WithTooltip>
          )}
        </TableCell>
        {hideNode || (
          <TableCell className="node">
            <Badge flat>
              <LinkToNode name={pod.getNodeName()} />
            </Badge>
          </TableCell>
        )}
        <TableCell className="namespace">
          <Badge flat>
            <LinkToNamespace namespace={pod.getNs()} />
          </Badge>
        </TableCell>
        <TableCell className="ready">
          {`${pod.getRunningContainers().length} / ${pod.getContainers().length}`}
        </TableCell>
        <TableCell className="ports">
          <PodPortsCell pod={pod} />
        </TableCell>
        <TableCell className="cpu">{this.renderCpuUsage(`cpu-${pod.getId()}`, metrics.cpu)}</TableCell>
        <TableCell className="memory">{this.renderMemoryUsage(`memory-${pod.getId()}`, metrics.memory)}</TableCell>
        <TableCell className={cssNames("status", kebabCase(pod.getStatusMessage()))}>
          {pod.getStatusMessage()}
        </TableCell>
      </TableRow>
    );
  }

  render() {
    const { owner, pods, podStore } = this.props;

    const hideNode = owner.kind === "Node";

    if (!podStore.isLoaded) {
      return (
        <div className="PodDetailsList flex justify-center">
          <Spinner />
        </div>
      );
    }

    if (!pods.length) {
      return null;
    }

    const virtual = pods.length > detailsTableRows;

    return (
      <div className="PodDetailsList flex flex-col">
        <DrawerTitle>Pods</DrawerTitle>
        <Table
          tableId="workloads_pod_details_list"
          items={pods}
          selectable
          scrollable={false}
          virtual={virtual}
          virtualHeight={detailsTableVirtualHeight}
          sortable={{
            [sortBy.name]: (pod) => pod.getName(),
            [sortBy.node]: (pod) => pod.getNodeName(),
            [sortBy.namespace]: (pod) => pod.getNs(),
            [sortBy.cpu]: (pod) => podStore.getPodKubeMetrics(pod).cpu || 0,
            [sortBy.memory]: (pod) => podStore.getPodKubeMetrics(pod).memory || 0,
          }}
          sortByDefault={{ sortBy: sortBy.cpu, orderBy: "desc" }}
          sortSyncWithUrl={false}
          getTableRow={this.getTableRow}
          renderRow={virtual ? undefined : (pod) => this.getTableRow(pod.getId())}
          className="grow shrink-0 basis-0"
        >
          <TableHead flat sticky={virtual}>
            <TableCell className="name" sortBy={sortBy.name}>
              Name
            </TableCell>
            {hideNode || (
              <TableCell className="node" sortBy={sortBy.node}>
                Node
              </TableCell>
            )}
            <TableCell className="namespace" sortBy={sortBy.namespace}>
              Namespace
            </TableCell>
            <TableCell className="ready">Ready</TableCell>
            <TableCell className="ports">Ports</TableCell>
            <TableCell className="cpu" sortBy={sortBy.cpu}>
              CPU
            </TableCell>
            <TableCell className="memory" sortBy={sortBy.memory}>
              Memory
            </TableCell>
            <TableCell className="status">Status</TableCell>
          </TableHead>
        </Table>
      </div>
    );
  }
}

export const PodDetailsList = withInjectables<Dependencies, PodDetailsListProps>(NonInjectedPodDetailsList, {
  getProps: (di, props) => ({
    ...props,
    podStore: di.inject(podStoreInjectable),
    showDetails: di.inject(showDetailsInjectable),
  }),
});
