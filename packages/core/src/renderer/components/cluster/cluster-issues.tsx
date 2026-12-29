/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import { Icon } from "@freelensapp/icon";
import { Spinner } from "@freelensapp/spinner";
import { cssNames, prevDefault } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { computed, observableRef } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import { getLoadErrorMessage } from "../../utils/get-load-error-message";
import { ReactiveDuration } from "../duration/reactive-duration";
import { getEventCount, getEventLastSeen, getEventLastSeenTime } from "../events/event-occurrence";
import { getInvolvedObjectKey } from "../events/store";
import eventStoreInjectable from "../events/store.injectable";
import kubeSelectedUrlParamInjectable from "../kube-detail-params/kube-selected-url.injectable";
import toggleKubeDetailsPaneInjectable from "../kube-detail-params/toggle-details.injectable";
import { SubHeader } from "../layout/sub-header";
import namespaceStoreInjectable from "../namespaces/store.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import { Table, TableCell, TableHead, TableRow } from "../table";
import { WithTooltip } from "../with-tooltip";
import styles from "./cluster-issues.module.scss";

import type { IComputedValue } from "mobx";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { PageParam } from "../../navigation/page-param";
import type { LensTheme } from "../../themes/lens-theme";
import type { EventStore } from "../events/store";
import type { ToggleKubeDetailsPane } from "../kube-detail-params/toggle-details.injectable";
import type { NamespaceStore } from "../namespaces/store";
import type { NodeStore } from "../nodes/store";

export interface ClusterIssuesProps {
  className?: string;

  /**
   * Called when the user asks to load the events again after a failed load.
   */
  onRetry?: () => void;
}

interface Warning {
  getId: () => string;
  getName: () => string;
  kind: string;
  reason: string;
  message: string | undefined;
  count?: number;
  lastSeen?: string;
  lastSeenMs: number;
  selfLink: string;
}

enum sortBy {
  reason = "reason",
  object = "object",
  count = "count",
  lastSeen = "last-seen",
}

function toTimeMs(time: string | undefined): number {
  const ms = time ? Date.parse(time) : Number.NaN;

  return Number.isNaN(ms) ? 0 : ms;
}

interface Dependencies {
  activeTheme: IComputedValue<LensTheme>;
  nodeStore: NodeStore;
  namespaceStore: NamespaceStore;
  eventStore: EventStore;
  apiManager: ApiManager;
  kubeSelectedUrlParam: PageParam<string>;
  toggleKubeDetailsPane: ToggleKubeDetailsPane;
}

@observer
class NonInjectedClusterIssues extends React.Component<ClusterIssuesProps & Dependencies> {
  // mobx-react 9 forbids reading this.props inside a derivation. getTableRow is
  // invoked from the Table/virtual-list row renderer — a derivation other than this
  // component's own render — so it (and the warnings getter it calls) reads props
  // from this observable snapshot, refreshed on every update, instead of this.props.
  @observableRef private accessor observableProps: Readonly<ClusterIssuesProps & Dependencies>;

  constructor(props: ClusterIssuesProps & Dependencies) {
    super(props);
    this.observableProps = props;
  }

  componentDidMount() {
    void this.loadEvents();
  }

  private async loadEvents() {
    // The explicit list of namespaces is required to avoid loading items only
    // from the current namespace.
    await this.props.namespaceStore.loadAll({ namespaces: [] });
    const namespaces = this.props.namespaceStore.items.map((ns) => ns.getName());

    // A load of no namespaces asks for nothing and succeeds, which would hide
    // that the events could not be loaded.
    if (namespaces.length) {
      this.props.eventStore.loadAll({ namespaces });
    }
  }

  private retry = () => {
    this.props.onRetry?.();
    void this.loadEvents();
  };

  componentDidUpdate() {
    this.observableProps = this.props;
  }

  // Goes through every event of the cluster. Each row reads it, so it is computed once per change.
  @computed get warnings(): Warning[] {
    const { nodeStore, eventStore, apiManager } = this.observableProps;

    return [
      ...nodeStore.items.flatMap((node) =>
        node.getWarningConditions().map(({ type, reason, message, lastTransitionTime }) => ({
          selfLink: node.selfLink,
          getId: () => `${node.getId()}/${type}`,
          getName: () => node.getName(),
          kind: node.kind,
          reason: reason || type,
          message,
          lastSeen: lastTransitionTime,
          lastSeenMs: toTimeMs(lastTransitionTime),
        })),
      ),
      ...eventStore.getWarnings().map((warning) => ({
        getId: () => getInvolvedObjectKey(warning),
        getName: () => warning.involvedObject.name,
        kind: warning.involvedObject.kind,
        reason: warning.reason ?? "",
        message: warning.message,
        count: getEventCount(warning),
        lastSeen: getEventLastSeen(warning),
        lastSeenMs: getEventLastSeenTime(warning),
        selfLink: apiManager.lookupApiLink(warning.involvedObject, warning),
      })),
    ];
  }

  getTableRow = (uid: string) => {
    const { warnings } = this;
    // Called from the Table/virtual-list row renderer (a foreign derivation), so read
    // props from the observable snapshot instead of this.props (mobx-react 9).
    const { kubeSelectedUrlParam, toggleKubeDetailsPane: toggleDetails } = this.observableProps;
    const warning = warnings.find((warn) => warn.getId() == uid);

    if (!warning) {
      return undefined;
    }

    const { getId, getName, reason, message, kind, count, lastSeen, selfLink } = warning;

    return (
      <TableRow
        key={getId()}
        sortItem={warning}
        selected={selfLink === kubeSelectedUrlParam.get()}
        onClick={prevDefault(() => toggleDetails(selfLink))}
      >
        <TableCell className={cssNames(styles.TableCell, styles.reason)}>
          <WithTooltip>{reason}</WithTooltip>
        </TableCell>
        <TableCell className={cssNames(styles.TableCell, styles.message)}>
          <WithTooltip>{message ?? "<unknown>"}</WithTooltip>
        </TableCell>
        <TableCell className={cssNames(styles.TableCell, styles.object)}>
          <WithTooltip>{`${kind}: ${getName()}`}</WithTooltip>
        </TableCell>
        <TableCell className={cssNames(styles.TableCell, styles.count)}>{count}</TableCell>
        <TableCell className={cssNames(styles.TableCell, styles.lastSeen)}>
          <WithTooltip tooltip={lastSeen ? new Date(lastSeen) : undefined}>
            <ReactiveDuration timestamp={lastSeen} />
          </WithTooltip>
        </TableCell>
      </TableRow>
    );
  };

  renderLoadError() {
    return (
      <div
        className={cssNames(styles.loadError, "flex flex-col grow shrink-0 basis-0 gap-2 items-center justify-start")}
        data-testid="cluster-issues-load-error"
      >
        <Icon className={styles.Icon} material="warning" big />
        <p className={styles.title}>The events could not be loaded</p>
        {this.props.eventStore.loadErrors.map((error, index) => (
          <p key={index}>{getLoadErrorMessage(error)}</p>
        ))}
        <Button primary label="Retry" onClick={this.retry} />
      </div>
    );
  }

  renderContent() {
    const { warnings } = this;
    const { eventStore } = this.props;

    if (!eventStore.isLoaded) {
      return eventStore.failedLoading && !eventStore.isLoading ? this.renderLoadError() : <Spinner center />;
    }

    if (!warnings.length) {
      return (
        <div
          className={cssNames(styles.noIssues, "flex flex-col grow shrink-0 basis-0 gap-2 items-center justify-start")}
        >
          <Icon className={styles.Icon} material="check" big sticker />
          <p className={styles.title}>No issues found</p>
          <p>Everything is fine in the Cluster</p>
        </div>
      );
    }

    return (
      <>
        <SubHeader className={styles.SubHeader}>
          <Icon material="error_outline" />
          {` Warnings: ${warnings.length}`}
        </SubHeader>
        <Table
          tableId="cluster_issues"
          items={warnings}
          virtual
          selectable
          sortable={{
            [sortBy.reason]: (warning) => warning.reason,
            [sortBy.object]: (warning) => `${warning.kind}: ${warning.getName()}`,
            [sortBy.count]: (warning) => warning.count ?? 0,
            [sortBy.lastSeen]: (warning) => -warning.lastSeenMs,
          }}
          sortByDefault={{ sortBy: sortBy.lastSeen, orderBy: "asc" }}
          sortSyncWithUrl={false}
          getTableRow={this.getTableRow}
          className={cssNames("grow shrink-0 basis-0", this.props.activeTheme.get().type)}
        >
          <TableHead nowrap>
            <TableCell className={cssNames(styles.TableCell, styles.reason)} sortBy={sortBy.reason}>
              Reason
            </TableCell>
            <TableCell className={cssNames(styles.TableCell, styles.message)}>Message</TableCell>
            <TableCell className={cssNames(styles.TableCell, styles.object)} sortBy={sortBy.object}>
              Involved Object
            </TableCell>
            <TableCell className={cssNames(styles.TableCell, styles.count)} sortBy={sortBy.count}>
              Count
            </TableCell>
            <TableCell className={cssNames(styles.TableCell, styles.lastSeen)} sortBy={sortBy.lastSeen}>
              Last Seen
            </TableCell>
          </TableHead>
        </Table>
      </>
    );
  }

  render() {
    return (
      <div className={cssNames(styles.ClusterIssues, "flex flex-col", this.props.className)}>
        {this.renderContent()}
      </div>
    );
  }
}

export const ClusterIssues = withInjectables<Dependencies, ClusterIssuesProps>(NonInjectedClusterIssues, {
  getProps: (di, props) => ({
    ...props,
    activeTheme: di.inject(activeThemeInjectable),
    apiManager: di.inject(apiManagerInjectable),
    eventStore: di.inject(eventStoreInjectable),
    namespaceStore: di.inject(namespaceStoreInjectable),
    nodeStore: di.inject(nodeStoreInjectable),
    kubeSelectedUrlParam: di.inject(kubeSelectedUrlParamInjectable),
    toggleKubeDetailsPane: di.inject(toggleKubeDetailsPaneInjectable),
  }),
});
