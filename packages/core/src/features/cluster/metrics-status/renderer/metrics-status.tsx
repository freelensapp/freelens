/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import { Icon } from "@freelensapp/icon";
import { Spinner } from "@freelensapp/spinner";
import { withInjectables } from "@ogre-tools/injectable-react";
import { toJS } from "mobx";
import { observer } from "mobx-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SubTitle } from "../../../../renderer/components/layout/sub-title";
import userPreferencesStateInjectable from "../../../user-preferences/common/state.injectable";
import styles from "./metrics-status.module.scss";
import requestMetricsStatusInjectable from "./request-metrics-status.injectable";

import type { ReactNode } from "react";

import type { Cluster } from "../../../../common/cluster/cluster";
import type { UserPreferencesState } from "../../../user-preferences/common/state.injectable";
import type {
  MetricsFailure,
  MetricsGroup,
  MetricsServerStatus,
  MetricsStatus,
  PrometheusSource,
  PrometheusStatus,
} from "../common/channel";
import type { RequestMetricsStatus } from "./request-metrics-status.injectable";

/**
 * A changed setting reaches main on a channel of its own, so the check waits for it. It also keeps a check from
 * starting for every step of a change.
 */
export const settingsSettledMs = 500;

export interface ClusterMetricsStatusProps {
  cluster: Cluster;
}

interface Dependencies {
  requestMetricsStatus: RequestMetricsStatus;
  userPreferences: UserPreferencesState;
}

const nameOfGroup: Record<MetricsGroup, string> = {
  nodes: "the nodes",
  containers: "the containers",
  requests: "the requests and limits",
};

const levels = {
  success: { icon: "check_circle", className: styles.success },
  warning: { icon: "warning", className: styles.warning },
  error: { icon: "error", className: styles.error },
  info: { icon: "info", className: styles.info },
};

interface LineProps {
  level: keyof typeof levels;
  children: ReactNode;
  "data-testid": string;
}

const Line = ({ level, children, "data-testid": testId }: LineProps) => (
  <div className={styles.line} data-testid={testId} data-level={level}>
    <Icon material={levels[level].icon} small className={levels[level].className} />
    <div>{children}</div>
  </div>
);

const listFormat = new Intl.ListFormat("en");
const namesOf = (groups: MetricsGroup[]) => listFormat.format(groups.map((group) => nameOfGroup[group]));
const reasonOf = ({ httpStatus, message }: MetricsFailure) => (httpStatus ? `HTTP ${httpStatus}: ${message}` : message);
const nameOf = ({ provider, address, isAutoDetected }: PrometheusSource) =>
  `${provider} at ${address}${isAutoDetected ? " (auto-detected)" : ""}`;

const PrometheusLine = ({ status }: { status: PrometheusStatus }) => {
  const testId = "cluster-metrics-status-prometheus";

  switch (status.state) {
    case "answered": {
      const { source, withData, withoutData, failure } = status;

      if (withData.length === 0) {
        return (
          <Line level="warning" data-testid={testId}>
            {`${nameOf(source)} answers, but has none of the metrics of this cluster that this provider reads. Check that the right provider is selected.`}
            {failure && ` Some of the queries failed: ${reasonOf(failure)}`}
          </Line>
        );
      }

      return (
        <Line level={withoutData.length > 0 || failure ? "warning" : "success"} data-testid={testId}>
          {`${nameOf(source)} answers, and has the metrics of ${namesOf(withData)}.`}
          {withoutData.length > 0 && ` It has no metrics of ${namesOf(withoutData)}, so these stay empty.`}
          {failure && ` Some of the queries failed: ${reasonOf(failure)}`}
        </Line>
      );
    }

    case "failed":
      return (
        <Line level="error" data-testid={testId}>
          {`${status.source ? `The queries to ${nameOf(status.source)} failed` : "The search for Prometheus failed"}: ${reasonOf(status.failure)}`}
        </Line>
      );

    case "not-found": {
      const { provider, namespaces, forbiddenNamespaces } = status;
      const isAllForbidden = namespaces.length > 0 && forbiddenNamespaces.length === namespaces.length;

      return (
        <Line level="error" data-testid={testId}>
          {`No Prometheus service${provider ? ` of the provider ${provider}` : ""} was found in the namespaces to search.`}
          {isAllForbidden
            ? " You may not list the services in any of them. Add a namespace that you may read, or select a provider and set the address of the service."
            : forbiddenNamespaces.length > 0 &&
              ` You may not list the services in ${listFormat.format(forbiddenNamespaces)}.`}
        </Line>
      );
    }

    case "auto-detection-off":
      return (
        <Line level="info" data-testid={testId}>
          Prometheus is not used: auto-detection is turned off in the preferences, and no provider is selected.
        </Line>
      );
  }
};

const MetricsServerLine = ({ status }: { status: MetricsServerStatus }) => {
  const testId = "cluster-metrics-status-metrics-server";

  switch (status.state) {
    case "answered":
      return (
        <Line level="success" data-testid={testId}>
          Metrics Server answers. It has the current usage only, without charts over time.
        </Line>
      );
    case "not-installed":
      return (
        <Line level="info" data-testid={testId}>
          Metrics Server is not installed.
        </Line>
      );
    case "failed":
      return (
        <Line level="warning" data-testid={testId}>
          {`Metrics Server gives no usage of the nodes: ${reasonOf(status.failure)}`}
        </Line>
      );
  }
};

const StatusLines = ({ status }: { status: MetricsStatus }) => {
  const testId = "cluster-metrics-status-unchecked";

  switch (status.state) {
    case "fetching-disabled":
      return (
        <Line level="info" data-testid={testId}>
          Not checked, as fetching metrics is disabled.
        </Line>
      );
    case "disconnected":
      return (
        <Line level="info" data-testid={testId}>
          Not checked, as the cluster is not connected.
        </Line>
      );
    case "checked":
      return (
        <>
          <PrometheusLine status={status.prometheus} />
          <MetricsServerLine status={status.metricsServer} />
        </>
      );
  }
};

/**
 * Says whether the cluster has metrics with the settings of now, and why not. It asks when it is opened, after a change
 * of a setting, and when the user wants to.
 */
const NonInjectedClusterMetricsStatus = observer(
  ({ cluster, requestMetricsStatus, userPreferences }: ClusterMetricsStatusProps & Dependencies) => {
    const [status, setStatus] = useState<MetricsStatus>();
    const [error, setError] = useState<string>();
    const lastCheck = useRef(0);
    const { clusterName: _clusterName, icon: _icon, hiddenMetrics: _hiddenMetrics, ...settings } = cluster.preferences;
    const subject = JSON.stringify([
      cluster.id,
      cluster.available.get(),
      toJS(settings),
      userPreferences.fetchMetrics,
      userPreferences.autoDetectPrometheus,
    ]);

    const check = useCallback(async () => {
      const id = ++lastCheck.current;

      setStatus(undefined);
      setError(undefined);

      try {
        const answer = await requestMetricsStatus(cluster.id);

        // Only the latest check is about the settings of now.
        if (id === lastCheck.current) {
          setStatus(answer);
        }
      } catch (reason) {
        if (id === lastCheck.current) {
          setError(String(reason));
        }
      }
    }, [cluster.id, requestMetricsStatus]);

    useEffect(() => {
      lastCheck.current++;
      setStatus(undefined);
      setError(undefined);

      const timer = setTimeout(() => void check(), settingsSettledMs);

      return () => {
        clearTimeout(timer);
        lastCheck.current++;
      };
    }, [subject, check]);

    const isChecking = !status && !error;

    return (
      <section data-testid="cluster-metrics-status">
        <SubTitle title="Metrics status" />
        <div className={styles.lines} aria-live="polite">
          {isChecking && (
            <div className={styles.line} data-testid="cluster-metrics-status-checking">
              <Spinner singleColor />
              <div>Checking…</div>
            </div>
          )}
          {status && <StatusLines status={status} />}
          {error && (
            <Line level="error" data-testid="cluster-metrics-status-unchecked">
              {`The check failed: ${error}`}
            </Line>
          )}
        </div>
        <Button
          primary
          className="self-start"
          label="Check again"
          disabled={isChecking}
          onClick={() => void check()}
          data-testid="cluster-metrics-status-check-again"
        />
      </section>
    );
  },
);

export const ClusterMetricsStatus = withInjectables<Dependencies, ClusterMetricsStatusProps>(
  NonInjectedClusterMetricsStatus,
  {
    getProps: (di, props) => ({
      ...props,
      requestMetricsStatus: di.inject(requestMetricsStatusInjectable),
      userPreferences: di.inject(userPreferencesStateInjectable),
    }),
  },
);
