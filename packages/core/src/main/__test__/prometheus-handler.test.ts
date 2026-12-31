/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { prometheusProviderInjectionToken } from "@freelensapp/prometheus";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../common/cluster/cluster";
import userPreferencesStateInjectable from "../../features/user-preferences/common/state.injectable";
import prometheusHandlerInjectable from "../cluster/prometheus-handler/prometheus-handler.injectable";
import createFreelensK8sProxyInjectable from "../freelens-k8s-proxy/create-freelens-k8s-proxy.injectable";
import freelensProxyPortInjectable from "../freelens-proxy/freelens-proxy-port.injectable";
import writeJsonFileInjectable from "../fs/write-json-file.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";

import type { PrometheusProvider } from "@freelensapp/prometheus";

import type { DiContainer } from "@ogre-tools/injectable";

enum ServiceResult {
  Success,
  Failure,
}

const createTestPrometheusProvider = (kind: string, alwaysFail: ServiceResult): PrometheusProvider => ({
  kind,
  name: "TestProvider1",
  isConfigurable: false,
  getQuery: () => {
    throw new Error("getQuery is not implemented.");
  },
  getPrometheusService: async () => {
    switch (alwaysFail) {
      case ServiceResult.Success:
        return {
          kind,
          namespace: "default",
          port: 7000,
          service: "",
        };
      case ServiceResult.Failure:
        throw new Error("does fail");
    }
  },
});

describe("PrometheusHandler", () => {
  let di: DiContainer;
  let cluster: Cluster;

  beforeEach(async () => {
    di = getDiForUnitTesting();
    di.override(createFreelensK8sProxyInjectable, () => () => ({
      apiPrefix: "/some-api-prefix",
      exit: () => {},
      run: async () => {},
      port: 9191,
      isRunning: true,
    }));
    di.override(directoryForUserDataInjectable, () => "/some-user-data-dir");
    di.inject(freelensProxyPortInjectable).set(12345);

    runInAction(() => {
      di.inject(userPreferencesStateInjectable).autoDetectPrometheus = true;
    });

    const writeJsonFile = di.inject(writeJsonFileInjectable);
    const kubeConfigPath = "/some/path-to-a-config";
    const contextName = "some-context-name";

    await writeJsonFile(kubeConfigPath, {
      apiVersion: "v1",
      kind: "Config",
      clusters: [
        {
          name: "some-cluster-name",
          cluster: {
            server: "https://localhost:8989",
          },
        },
      ],
      users: [
        {
          name: "some-user-name",
        },
      ],
      contexts: [
        {
          name: contextName,
          context: {
            user: "some-user-name",
            cluster: "some-cluster-name",
          },
        },
      ],
    });

    cluster = new Cluster({
      contextName,
      id: "some-cluster-id",
      kubeConfigPath,
    });
  });

  describe("getPrometheusService", () => {
    it.each([[0], [1], [2], [3]])("should throw after %d failure(s)", async (failures) => {
      runInAction(() => {
        for (let i = 0; i < failures; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-failure-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_failure_${i}`, ServiceResult.Failure),
            }),
          );
        }
      });

      await expect(() => di.inject(prometheusHandlerInjectable, cluster).getPrometheusDetails()).rejects.toThrowError();
    });

    it.each([
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
    ])("should pick the first provider of %d success(es) after %d failure(s)", async (successes, failures) => {
      runInAction(() => {
        for (let i = 0; i < failures; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-failure-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_failure_${i}`, ServiceResult.Failure),
            }),
          );
        }

        for (let i = 0; i < successes; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-success-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_success_${i}`, ServiceResult.Success),
            }),
          );
        }
      });

      const details = await di.inject(prometheusHandlerInjectable, cluster).getPrometheusDetails();

      expect(details.provider.kind === `id_failure_${failures}`);
    });

    it.each([
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
    ])("should pick the first provider of %d success(es) before %d failure(s)", async (successes, failures) => {
      runInAction(() => {
        for (let i = 0; i < failures; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-failure-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_failure_${i}`, ServiceResult.Failure),
            }),
          );
        }

        for (let i = 0; i < successes; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-success-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_success_${i}`, ServiceResult.Success),
            }),
          );
        }
      });

      const details = await di.inject(prometheusHandlerInjectable, cluster).getPrometheusDetails();

      expect(details.provider.kind === "id_failure_0");
    });

    it.each([
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
    ])("should pick the first provider of %d success(es) between %d failure(s)", async (successes, failures) => {
      const beforeSuccesses = Math.floor(successes / 2);

      runInAction(() => {
        for (let i = 0; i < beforeSuccesses; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-success-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_success_${i}`, ServiceResult.Success),
            }),
          );
        }

        for (let i = 0; i < failures; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-failure-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_failure_${i}`, ServiceResult.Failure),
            }),
          );
        }

        for (let i = beforeSuccesses; i < successes; i += 1) {
          di.register(
            getInjectable({
              id: `test-prometheus-provider-success-${i}`,
              injectionToken: prometheusProviderInjectionToken,
              instantiate: () => createTestPrometheusProvider(`id_success_${i}`, ServiceResult.Success),
            }),
          );
        }
      });

      const details = await di.inject(prometheusHandlerInjectable, cluster).getPrometheusDetails();

      expect(details.provider.kind === "id_success_0");
    });

    it("does not try the providers when auto-detection is turned off in the preferences", async () => {
      const provider = createTestPrometheusProvider("some-kind", ServiceResult.Success);
      const getPrometheusService = vi.spyOn(provider, "getPrometheusService");

      runInAction(() => {
        di.register(
          getInjectable({
            id: "test-prometheus-provider",
            injectionToken: prometheusProviderInjectionToken,
            instantiate: () => provider,
          }),
        );
        di.inject(userPreferencesStateInjectable).autoDetectPrometheus = false;
      });

      const handler = di.inject(prometheusHandlerInjectable, cluster);

      await expect(handler.getPrometheusDetails()).rejects.toThrow("turned off in the preferences");
      expect(getPrometheusService).not.toHaveBeenCalled();

      runInAction(() => {
        cluster.preferences.prometheusProvider = { type: "some-kind" };
      });

      await expect(handler.getPrometheusDetails()).resolves.toMatchObject({ provider: { kind: "some-kind" } });
    });
  });
});
