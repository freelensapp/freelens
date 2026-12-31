/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { Secret, SecretType, ServiceAccount } from "@freelensapp/kube-object";
import { showCheckedErrorNotificationInjectable } from "@freelensapp/notifications";
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForKubeConfigsInjectable from "../../../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import directoryForUserDataInjectable from "../../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../../common/cluster/cluster";
import selectedNamespacesStorageInjectable from "../../../../../features/namespace-filtering/renderer/storage.injectable";
import hostedClusterInjectable from "../../../../cluster-frame-context/hosted-cluster.injectable";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../../test-utils/renderFor";
import { ServiceAccountsDetails } from "../details";

import type { SecretApi } from "@freelensapp/kube-api";
import type { ShowCheckedErrorNotification } from "@freelensapp/notifications";

import type { RenderResult } from "@testing-library/react";

import type { DiRender } from "../../../test-utils/renderFor";

const serviceAccount = new ServiceAccount({
  apiVersion: "v1",
  kind: "ServiceAccount",
  metadata: {
    name: "some-account",
    namespace: "default",
    resourceVersion: "1",
    selfLink: "/api/v1/namespaces/default/serviceaccounts/some-account",
    uid: "account-1",
  },
  secrets: [{ name: "some-secret" }],
});

const makeSecret = (uid: string, token: string, creationTimestamp = "2020-01-15T12:00:00Z") =>
  new Secret({
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: "some-secret",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/api/v1/namespaces/default/secrets/some-secret",
      uid,
      creationTimestamp,
    },
    type: SecretType.ServiceAccountToken,
    data: { token },
  });

describe("<ServiceAccountsDetails /> when the secret of the token changes in the cluster", () => {
  let render: DiRender;
  let result: RenderResult;
  let getSecret: ReturnType<typeof vi.fn<SecretApi["get"]>>;
  let showCheckedErrorNotification: ReturnType<typeof vi.fn<ShowCheckedErrorNotification>>;

  const open = async () => {
    result = render(<ServiceAccountsDetails object={serviceAccount} />);
    await act(async () => {});
  };
  const showValue = () =>
    act(async () => {
      result.getByText("lock_open").click();
    });

  beforeEach(async () => {
    const di = getDiForUnitTesting();

    getSecret = vi.fn<SecretApi["get"]>().mockResolvedValue(makeSecret("secret-1", "old-token"));
    showCheckedErrorNotification = vi.fn();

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
    di.override(secretApiInjectable, () => ({ get: getSecret }) as Partial<SecretApi> as SecretApi);
    di.override(showCheckedErrorNotificationInjectable, () => showCheckedErrorNotification);

    render = renderFor(di);

    await open();
  });

  it("does not show the token before it is asked for", () => {
    expect(result.baseElement).toHaveTextContent("some-secret");
    expect(result.baseElement).not.toHaveTextContent("old-token");
  });

  it("reveals the token of the cluster", async () => {
    await showValue();

    expect(result.baseElement).toHaveTextContent("old-token");
  });

  it("reveals the current token when the secret changed while the details are open", async () => {
    getSecret.mockResolvedValue(makeSecret("secret-1", "new-token"));
    await showValue();

    expect(result.baseElement).toHaveTextContent("new-token");
    expect(result.baseElement).not.toHaveTextContent("old-token");
  });

  it("reports why the token cannot be read, and does not reveal the old one", async () => {
    const error = new Error('secrets "some-secret" not found');

    getSecret.mockRejectedValue(error);
    await showValue();

    expect(showCheckedErrorNotification).toHaveBeenCalledWith(error, expect.any(String));
    expect(result.baseElement).not.toHaveTextContent("old-token");
    expect(result.getByText("lock_open")).toBeInTheDocument();
  });

  describe("when the details are opened again after the secret was replaced", () => {
    beforeEach(async () => {
      await showValue();
      getSecret.mockResolvedValue(makeSecret("secret-2", "new-token", "2024-06-15T12:00:00Z"));

      result.unmount();
      await open();
    });

    it("shows when the current secret was created", () => {
      expect(result.baseElement).toHaveTextContent("2024");
      expect(result.baseElement).not.toHaveTextContent("2020");
    });

    it("reveals the current token", async () => {
      await showValue();

      expect(result.baseElement).toHaveTextContent("new-token");
      expect(result.baseElement).not.toHaveTextContent("old-token");
    });
  });

  it("shows no values of a secret that is gone when the details are opened again", async () => {
    getSecret.mockRejectedValue(new Error('secrets "some-secret" not found'));

    result.unmount();
    await open();

    expect(result.baseElement).toHaveTextContent("some-secret");
    expect(result.baseElement).toHaveTextContent("<unknown>");
    expect(result.queryByText("lock_open")).not.toBeInTheDocument();
  });
});
