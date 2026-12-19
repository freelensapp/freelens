/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kubeEventApiInjectable } from "@freelensapp/kube-api-specifics";
import { type KubeEvent, KubeObject } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { cssNames, prevDefault } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observableRef, runInAction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import { DrawerTitle } from "../drawer";
import { ReactiveDuration } from "../duration/reactive-duration";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import { Table, TableCell, TableHead, TableRow } from "../table";
import { detailsTableRows, detailsTableVirtualHeight } from "../table/details-table-rows";
import { WithTooltip } from "../with-tooltip";
import { getEventCount, getEventLastSeen, getEventLastSeenTime } from "./event-occurrence";
import styles from "./kube-event-details.module.scss";
import eventStoreInjectable from "./store.injectable";

import type { KubeEventApi } from "@freelensapp/kube-api";
import type { Logger } from "@freelensapp/logger";

import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { ShowDetails } from "../kube-detail-params/show-details.injectable";
import type { EventStore } from "./store";

export interface KubeEventDetailsProps {
  object: KubeObject;
}

interface Dependencies {
  subscribeStores: SubscribeStores;
  eventStore: EventStore;
  kubeEventApi: KubeEventApi;
  showDetails: ShowDetails;
  logger: Logger;
}

// A copy: the events come from a computed value of the store, and this runs while rendering.
export function sortEvents(events: KubeEvent[]): KubeEvent[] {
  return [...events].sort((a, b) => getEventLastSeenTime(b) - getEventLastSeenTime(a));
}

function renderMessageTooltip(event: KubeEvent) {
  const { fieldPath } = event.involvedObject;

  if (!fieldPath) {
    return event.message;
  }

  return (
    <>
      <div>{event.message}</div>
      <div className={styles.subObject}>{`Sub-object: ${fieldPath}`}</div>
    </>
  );
}

// As in the event store, a Node's events go by its name: their involvedObject.uid is not reliable.
function involvedObjectFieldSelector(object: KubeObject): string {
  return object.kind === "Node"
    ? `involvedObject.kind=Node,involvedObject.name=${object.getName()}`
    : `involvedObject.uid=${object.getId()}`;
}

function isAbout(object: KubeObject, event: KubeEvent): boolean {
  return object.kind === "Node"
    ? event.involvedObject.kind === "Node" && event.involvedObject.name === object.getName()
    : event.involvedObject.uid === object.getId();
}

// An object that changes often, such as a Lease, would otherwise list its events on every change.
const relistIntervalMs = 10_000;

@observer
class NonInjectedKubeEventDetails extends React.Component<KubeEventDetailsProps & Dependencies> {
  private readonly disposers: (() => void)[] = [];

  // The event store holds the events of the selected namespaces only, which may
  // leave out the object's, so they are also listed for the object alone, as
  // kubectl describe does.
  @observableRef private accessor ownEvents: KubeEvent[] = [];
  private loaded: { uid: string; resourceVersion: string; at: number } | undefined;
  private relistTimer: ReturnType<typeof setTimeout> | undefined;

  // mobx-react 9 forbids reading this.props inside a derivation. getTableRow is
  // invoked from the virtual list of the table (a derivation other than this
  // component's own render), so it reads props from this observable snapshot,
  // refreshed on every update, instead of this.props.
  @observableRef private accessor observableProps: Readonly<KubeEventDetailsProps & Dependencies>;

  constructor(props: KubeEventDetailsProps & Dependencies) {
    super(props);
    this.observableProps = props;
  }

  componentDidMount() {
    this.disposers.push(this.props.subscribeStores([this.props.eventStore]));
    void this.loadOwnEvents();
  }

  componentDidUpdate() {
    this.observableProps = this.props;
    void this.loadOwnEvents();
  }

  componentWillUnmount() {
    this.loaded = undefined;
    clearTimeout(this.relistTimer);
    this.disposers.forEach((dispose) => dispose());
  }

  // Listed again when the object changes, which it usually does along with its
  // events, at most once per interval: a change within the interval is listed
  // at its end.
  private async loadOwnEvents() {
    const { object, kubeEventApi, logger } = this.props;

    if (!(object instanceof KubeObject)) {
      return;
    }

    const uid = object.getId();
    const resourceVersion = object.getResourceVersion();
    const { loaded } = this;

    if (loaded?.uid === uid) {
      if (loaded.resourceVersion === resourceVersion) {
        return;
      }

      const wait = loaded.at + relistIntervalMs - Date.now();

      if (wait > 0) {
        this.relistTimer ??= setTimeout(() => {
          this.relistTimer = undefined;
          void this.loadOwnEvents();
        }, wait);

        return;
      }
    }

    clearTimeout(this.relistTimer);
    this.relistTimer = undefined;

    const current = { uid, resourceVersion, at: Date.now() };

    this.loaded = current;

    try {
      const events = await kubeEventApi.list(
        { namespace: object.getNs() ?? "" },
        { fieldSelector: involvedObjectFieldSelector(object) },
      );

      if (this.loaded === current) {
        runInAction(() => {
          this.ownEvents = events ?? [];
        });
      }
    } catch (error) {
      logger.warn("[KubeEventDetails]: failed to list the events of an object", error);
    }
  }

  // Takes the store as an argument, since getTableRow reads it from observableProps.
  private getEvents(object: KubeObject, eventStore: EventStore): KubeEvent[] {
    const events = new Map<string, KubeEvent>();

    for (const event of this.ownEvents) {
      if (isAbout(object, event)) {
        events.set(event.getId(), event);
      }
    }

    // The store's copies come from its watch, so they are the more recent.
    for (const event of eventStore.getEventsByObject(object)) {
      events.set(event.getId(), event);
    }

    return [...events.values()];
  }

  renderRow(event: KubeEvent) {
    const lastSeen = getEventLastSeen(event);

    return (
      <TableRow
        key={event.getId()}
        nowrap
        testId={`kube-event-details-row-${event.getId()}`}
        onClick={prevDefault(() => this.observableProps.showDetails(event.selfLink, false))}
      >
        <TableCell className={cssNames(styles.reason, { [styles.warning]: event.isWarning() })}>
          <WithTooltip expandable={false} data-testid={`kube-event-details-reason-${event.getId()}`}>
            {event.reason}
          </WithTooltip>
        </TableCell>
        <TableCell className={styles.message}>
          <WithTooltip
            expandable={false}
            tooltip={renderMessageTooltip(event)}
            data-testid={`kube-event-details-message-${event.getId()}`}
          >
            {event.message}
          </WithTooltip>
        </TableCell>
        <TableCell className={styles.source}>
          <WithTooltip expandable={false} data-testid={`kube-event-details-source-${event.getId()}`}>
            {event.getSource()}
          </WithTooltip>
        </TableCell>
        <TableCell className={styles.count} data-testid={`kube-event-details-count-${event.getId()}`}>
          {getEventCount(event)}
        </TableCell>
        <TableCell className={styles.lastSeen}>
          <WithTooltip
            expandable={false}
            tooltip={lastSeen ? new Date(lastSeen) : undefined}
            data-testid={`kube-event-details-last-seen-${event.getId()}`}
          >
            <ReactiveDuration timestamp={lastSeen} />
          </WithTooltip>
        </TableCell>
      </TableRow>
    );
  }

  getTableRow = (uid: string) => {
    const { object, eventStore } = this.observableProps;
    const event = this.getEvents(object, eventStore).find((event) => event.getId() === uid);

    return event ? this.renderRow(event) : undefined;
  };

  render() {
    const { object, eventStore } = this.props;

    if (!object) {
      return null;
    }

    if (!(object instanceof KubeObject)) {
      this.props.logger.error("[KubeEventDetails]: passed object that is not an instanceof KubeObject", object);

      return null;
    }

    const events = sortEvents(this.getEvents(object, eventStore));
    const virtual = events.length > detailsTableRows;

    return (
      <div>
        <DrawerTitle>
          <span>Events</span>
        </DrawerTitle>
        {events.length > 0 && (
          <div className={styles.KubeEventDetails}>
            <Table
              items={events}
              selectable
              autoSize={false}
              scrollable={false}
              virtual={virtual}
              virtualHeight={detailsTableVirtualHeight}
              getTableRow={this.getTableRow}
            >
              <TableHead flat sticky={false}>
                <TableCell className={styles.reason}>Reason</TableCell>
                <TableCell className={styles.message}>Message</TableCell>
                <TableCell className={styles.source}>Source</TableCell>
                <TableCell className={styles.count}>Count</TableCell>
                <TableCell className={styles.lastSeen}>Last Seen</TableCell>
              </TableHead>
              {!virtual && events.map((event) => this.renderRow(event))}
            </Table>
          </div>
        )}
        {events.length === 0 && <div className={styles.empty}>No events found</div>}
      </div>
    );
  }
}

export const KubeEventDetails = withInjectables<Dependencies, KubeEventDetailsProps>(NonInjectedKubeEventDetails, {
  getProps: (di, props) => ({
    ...props,
    subscribeStores: di.inject(subscribeStoresInjectable),
    eventStore: di.inject(eventStoreInjectable),
    kubeEventApi: di.inject(kubeEventApiInjectable),
    showDetails: di.inject(showDetailsInjectable),
    logger: di.inject(loggerInjectionToken),
  }),
});
