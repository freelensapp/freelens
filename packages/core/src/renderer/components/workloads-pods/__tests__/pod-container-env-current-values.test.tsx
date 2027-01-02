/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { configMapApiInjectable, secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { ConfigMap, Pod, Secret, SecretType } from "@freelensapp/kube-object";
import { base64 } from "@freelensapp/utilities";
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../common/cluster/cluster";
import selectedNamespacesStorageInjectable from "../../../../features/namespace-filtering/renderer/storage.injectable";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../test-utils/renderFor";
import { ContainerEnvironment } from "../pod-container-env";

import type { ConfigMapApi, SecretApi } from "@freelensapp/kube-api";

import type { RenderResult } from "@testing-library/react";

import type { DiRender } from "../../test-utils/renderFor";

const makePod = (uid: string, resourceVersion = "1") =>
  new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name: "some-pod",
      namespace: "default",
      resourceVersion,
      selfLink: "/api/v1/namespaces/default/pods/some-pod",
      uid,
    },
    spec: {
      containers: [
        {
          image: "some-image",
          name: "app",
          env: [
            { name: "SETTING", valueFrom: { configMapKeyRef: { name: "some-config", key: "setting" } } },
            { name: "PASSWORD", valueFrom: { secretKeyRef: { name: "some-secret", key: "password" } } },
          ],
          envFrom: [{ configMapRef: { name: "some-config" }, prefix: "FROM_" }, { secretRef: { name: "some-secret" } }],
        },
      ],
    },
  });

const makeConfigMap = (uid: string, setting: string) =>
  new ConfigMap({
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: {
      name: "some-config",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/api/v1/namespaces/default/configmaps/some-config",
      uid,
    },
    data: { setting },
  });

const makeSecret = (uid: string, data: Record<string, string>) =>
  new Secret({
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: "some-secret",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/api/v1/namespaces/default/secrets/some-secret",
      uid,
    },
    type: SecretType.Opaque,
    data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, base64.encode(value)])),
  });

describe("<ContainerEnvironment /> when the referenced objects change in the cluster", () => {
  let render: DiRender;
  let result: RenderResult;
  let getConfigMap: ReturnType<typeof vi.fn<ConfigMapApi["get"]>>;
  let getSecret: ReturnType<typeof vi.fn<SecretApi["get"]>>;

  const environmentOf = (pod: Pod) => (
    <ContainerEnvironment pod={pod} container={pod.getContainers()[0]} namespace="default" />
  );
  const open = async (pod: Pod) => {
    result = render(environmentOf(pod));
    await act(async () => {});
  };
  const revealPassword = () =>
    act(async () => {
      result.getAllByTestId("show-secret-button-for-default/some-secret:password")[0].click();
    });

  beforeEach(async () => {
    const di = getDiForUnitTesting();

    getConfigMap = vi.fn<ConfigMapApi["get"]>().mockResolvedValue(makeConfigMap("config-1", "blue"));
    getSecret = vi.fn<SecretApi["get"]>().mockResolvedValue(makeSecret("secret-1", { password: "old-password" }));

    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    di.override(directoryForKubeConfigsInjectable, () => "/some-kube-configs");
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(selectedNamespacesStorageInjectable, () => ({ get: () => ({}) }) as any);
    di.override(
      hostedClusterInjectable,
      () =>
        new Cluster({
          contextName: "some-context-name",
          id: "some-cluster-id",
          kubeConfigPath: "/some-path-to-a-kubeconfig",
        }),
    );
    di.override(configMapApiInjectable, () => ({ get: getConfigMap }) as Partial<ConfigMapApi> as ConfigMapApi);
    di.override(secretApiInjectable, () => ({ get: getSecret }) as Partial<SecretApi> as SecretApi);

    render = renderFor(di);

    await open(makePod("pod-1"));
    await revealPassword();
  });

  it("shows the values of the cluster", () => {
    expect(result.baseElement).toHaveTextContent("SETTING : blue");
    expect(result.baseElement).toHaveTextContent("FROM_setting : blue");
    expect(result.baseElement).toHaveTextContent("PASSWORD : old-password");
  });

  it("does not read the objects again for a watch event of the pod", async () => {
    getConfigMap.mockClear();
    getSecret.mockClear();

    result.rerender(environmentOf(makePod("pod-1", "2")));
    await act(async () => {});

    expect(getConfigMap).not.toHaveBeenCalled();
    expect(getSecret).not.toHaveBeenCalled();
    expect(result.baseElement).toHaveTextContent("SETTING : blue");
  });

  describe("when the same pod is opened again after they changed", () => {
    beforeEach(async () => {
      getConfigMap.mockResolvedValue(makeConfigMap("config-1", "green"));
      getSecret.mockResolvedValue(makeSecret("secret-1", { password: "rotated-password", extra: "value" }));

      result.unmount();
      await open(makePod("pod-1"));
    });

    it("shows the current values of the config map", () => {
      expect(result.baseElement).toHaveTextContent("SETTING : green");
      expect(result.baseElement).toHaveTextContent("FROM_setting : green");
      expect(result.baseElement).not.toHaveTextContent("blue");
    });

    it("shows the current keys of the secret", () => {
      expect(result.getByTestId("show-secret-button-for-default/some-secret:extra")).toBeInTheDocument();
    });

    it("reveals the current value of the secret", async () => {
      await revealPassword();

      expect(result.baseElement).toHaveTextContent("PASSWORD : rotated-password");
      expect(result.baseElement).not.toHaveTextContent("old-password");
    });
  });

  it("shows the current values when the pod is replaced by one of the same name", async () => {
    getConfigMap.mockResolvedValue(makeConfigMap("config-2", "red"));

    result.rerender(environmentOf(makePod("pod-2")));
    await act(async () => {});

    expect(result.baseElement).toHaveTextContent("SETTING : red");
    expect(result.baseElement).not.toHaveTextContent("blue");
  });

  it("shows the reference when the config map is gone", async () => {
    getConfigMap.mockRejectedValue(new Error('configmaps "some-config" not found'));

    result.unmount();
    await open(makePod("pod-1"));

    expect(result.baseElement).toHaveTextContent("configMapKeyRef(some-config)[setting]");
    expect(result.baseElement).not.toHaveTextContent("blue");
  });
});
