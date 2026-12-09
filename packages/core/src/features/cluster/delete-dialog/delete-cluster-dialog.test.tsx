/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { act, waitFor } from "@testing-library/react";
import * as yaml from "js-yaml";
import { beforeEach, describe, expect, it, type MockedFunction, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import directoryForKubeConfigsInjectable from "../../../common/app-paths/directory-for-kube-configs/directory-for-kube-configs.injectable";
import { Cluster } from "../../../common/cluster/cluster";
import navigateToCatalogInjectable from "../../../common/front-end-routing/routes/catalog/navigate-to-catalog.injectable";
import readFileInjectable from "../../../common/fs/read-file.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";
import normalizedPlatformInjectable from "../../../common/vars/normalized-platform.injectable";
import lockFileInjectable from "../../../main/fs/lock-file.injectable";
import kubectlBinaryNameInjectable from "../../../main/kubectl/binary-name.injectable";
import kubectlDownloadingNormalizedArchInjectable from "../../../main/kubectl/normalized-arch.injectable";
import openDeleteClusterDialogInjectable, {
  type OpenDeleteClusterDialog,
} from "../../../renderer/components/delete-cluster-dialog/open.injectable";
import {
  type ApplicationBuilder,
  getApplicationBuilder,
} from "../../../renderer/components/test-utils/get-application-builder";
import { advanceFakeTime } from "../../../test-utils/use-fake-time";
import requestClusterKubeconfigContextsInjectable from "../kubeconfig-contexts/renderer/request-cluster-kubeconfig-contexts.injectable";
import clustersStateInjectable from "../storage/common/state.injectable";

import type { ShowNotification } from "@freelensapp/notifications";

import type { RenderResult } from "@testing-library/react";

const currentClusterServerUrl = "https://localhost";
const nonCurrentClusterServerUrl = "http://localhost";
const multiClusterConfig = `
apiVersion: v1
clusters:
- cluster:
    server: ${currentClusterServerUrl}
  name: some-current-context-cluster
- cluster:
    server: ${nonCurrentClusterServerUrl}
  name: some-non-current-context-cluster
contexts:
- context:
    cluster: some-current-context-cluster
    user: some-user
  name: some-current-context
- context:
    cluster: some-non-current-context-cluster
    user: some-user
  name: some-non-current-context
current-context: some-current-context
kind: Config
preferences: {}
users:
- name: some-user
  user:
    token: kubeconfig-user-q4lm4:xxxyyyy
`;

const singleClusterServerUrl = "http://localhost";
const singleClusterConfig = `
apiVersion: v1
clusters:
- cluster:
    server: ${singleClusterServerUrl}
  name: some-cluster
contexts:
- context:
    cluster: some-cluster
    user: some-user
  name: some-context
current-context: some-context
kind: Config
preferences: {}
users:
- name: some-user
  user:
    token: kubeconfig-user-q4lm4:xxxyyyy
`;

describe("Deleting a cluster", () => {
  let builder: ApplicationBuilder;
  let openDeleteClusterDialog: OpenDeleteClusterDialog;
  let rendered: RenderResult;
  let kubeconfigContents: string;
  let lockEvents: string[];
  let lockError: Error | undefined;
  let showErrorNotification: MockedFunction<ShowNotification>;

  beforeEach(async () => {
    builder = getApplicationBuilder();
    lockEvents = [];
    lockError = undefined;
    showErrorNotification = vi.fn();

    builder.beforeApplicationStart(({ mainDi }) => {
      mainDi.override(lockFileInjectable, () => async (filePath) => {
        if (lockError) {
          throw lockError;
        }

        lockEvents.push(`lock ${filePath}`);

        return async () => {
          lockEvents.push(`release ${filePath}`);
        };
      });
      mainDi.override(kubectlBinaryNameInjectable, () => "kubectl");
      mainDi.override(kubectlDownloadingNormalizedArchInjectable, () => "amd64");
      mainDi.override(normalizedPlatformInjectable, () => "darwin");
    });

    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.override(showErrorNotificationInjectable, () => showErrorNotification);
      openDeleteClusterDialog = windowDi.inject(openDeleteClusterDialogInjectable);
    });

    builder.afterWindowStart(({ windowDi }) => {
      const navigateToCatalog = windowDi.inject(navigateToCatalogInjectable);

      act(() => navigateToCatalog());
    });

    rendered = await builder.render();
  });

  // As the context menu of the catalog does: main reads the kubeconfig of the
  // cluster, and the dialog gets what main answers.
  const openDialogFor = async (cluster: Cluster) => {
    await builder.mainDi.inject(writeFileInjectable)(cluster.kubeConfigPath.get(), kubeconfigContents);
    builder.mainDi.inject(clustersStateInjectable).set(cluster.id, cluster);

    const requestClusterKubeconfigContexts = builder.applicationWindow.only.di.inject(
      requestClusterKubeconfigContextsInjectable,
    );
    const { error, ...config } = await requestClusterKubeconfigContexts(cluster.id);

    expect(error).toBeUndefined();
    act(() => openDeleteClusterDialog(config, cluster));
  };

  describe("when the kubeconfig has multiple clusters", () => {
    let currentCluster: Cluster;
    let nonCurrentCluster: Cluster;

    beforeEach(() => {
      kubeconfigContents = multiClusterConfig;

      currentCluster = new Cluster({
        id: "some-current-context-cluster",
        contextName: "some-current-context",
        preferences: {
          clusterName: "some-current-context-cluster",
        },
        kubeConfigPath: "./temp-kube-config",
      });
      nonCurrentCluster = new Cluster({
        id: "some-non-current-context-cluster",
        contextName: "some-non-current-context",
        preferences: {
          clusterName: "some-non-current-context-cluster",
        },
        kubeConfigPath: "./temp-kube-config",
      });
    });

    describe("when the dialog is opened for the current cluster", () => {
      // TODO: replace with actual behaviour instead of technical use
      beforeEach(async () => {
        await openDialogFor(currentCluster);
        advanceFakeTime(1000);
        await rendered.findByTestId("delete-cluster-dialog");
      });

      it("renders", () => {
        expect(rendered.baseElement).toMatchSnapshot();
      });

      it("shows context switcher", () => {
        expect(rendered.queryByText("Select new context...")).toBeInTheDocument();
      });

      it("shows warning", () => {
        expect(rendered.queryByTestId("current-context-warning")).toBeInTheDocument();
      });
    });

    describe("when the dialog is opened for not the current cluster", () => {
      // TODO: replace with actual behaviour instead of technical use
      beforeEach(async () => {
        await openDialogFor(nonCurrentCluster);
        advanceFakeTime(1000);
        await rendered.findByTestId("delete-cluster-dialog");
      });

      it("renders", () => {
        expect(rendered.baseElement).toMatchSnapshot();
      });

      it("shows warning", () => {
        expect(rendered.queryByTestId("kubeconfig-change-warning")).toBeInTheDocument();
      });

      it("does not show context switcher", () => {
        expect(rendered.queryByText("Select new context...")).not.toBeInTheDocument();
      });

      describe("when context switching checkbox is clicked", () => {
        beforeEach(() => {
          rendered.getByTestId("delete-cluster-dialog-context-switch").click();
        });

        it("renders", () => {
          expect(rendered.baseElement).toMatchSnapshot();
        });

        it("shows context switcher", () => {
          expect(rendered.queryByText("Select new context...")).toBeInTheDocument();
        });
      });
    });
  });

  describe("when an internal kubeconfig cluster is used", () => {
    let currentCluster: Cluster;

    beforeEach(() => {
      kubeconfigContents = singleClusterConfig;

      const directoryForKubeConfigs = builder.applicationWindow.only.di.inject(directoryForKubeConfigsInjectable);
      const joinPaths = builder.applicationWindow.only.di.inject(joinPathsInjectable);

      currentCluster = new Cluster({
        id: "some-cluster",
        contextName: "some-context",
        preferences: {
          clusterName: "some-cluster",
        },
        kubeConfigPath: joinPaths(directoryForKubeConfigs, "some-cluster.json"),
      });
    });

    describe("when the dialog is opened", () => {
      // TODO: replace with actual behaviour instead of technical use
      beforeEach(async () => {
        await openDialogFor(currentCluster);
        advanceFakeTime(1000);
        await rendered.findByTestId("delete-cluster-dialog");
      });

      it("renders", () => {
        expect(rendered.baseElement).toMatchSnapshot();
      });

      it("shows warning", () => {
        expect(rendered.queryByTestId("internal-kubeconfig-warning")).toBeInTheDocument();
      });
    });
  });

  describe("when the kubeconfig has only one cluster", () => {
    let currentCluster: Cluster;

    beforeEach(() => {
      kubeconfigContents = singleClusterConfig;

      currentCluster = new Cluster({
        id: "some-cluster",
        contextName: "some-context",
        preferences: {
          clusterName: "some-cluster",
        },
        kubeConfigPath: "./temp-kube-config",
      });
    });

    describe("when the dialog is opened", () => {
      // TODO: replace with actual behaviour instead of technical use
      beforeEach(async () => {
        await openDialogFor(currentCluster);
        advanceFakeTime(1000);
        await rendered.findByTestId("delete-cluster-dialog");
      });

      it("renders", () => {
        expect(rendered.baseElement).toMatchSnapshot();
      });

      it("shows warning", () => {
        expect(rendered.queryByTestId("no-more-contexts-warning")).toBeInTheDocument();
      });
    });
  });

  describe("when the dialog is opened for not the current cluster of a kubeconfig with multiple clusters", () => {
    let nonCurrentCluster: Cluster;

    beforeEach(async () => {
      kubeconfigContents = multiClusterConfig;

      nonCurrentCluster = new Cluster({
        id: "some-non-current-context-cluster",
        contextName: "some-non-current-context",
        preferences: {
          clusterName: "some-non-current-context-cluster",
        },
        kubeConfigPath: "./temp-kube-config",
      });

      await openDialogFor(nonCurrentCluster);
      advanceFakeTime(1000);
      await rendered.findByTestId("delete-cluster-dialog");
    });

    describe("when the kubeconfig file has changed since and the deletion is confirmed", () => {
      beforeEach(async () => {
        const mainDi = builder.mainDi;

        mainDi.inject(clustersStateInjectable).set(nonCurrentCluster.id, nonCurrentCluster);
        await mainDi.inject(writeFileInjectable)(
          "./temp-kube-config",
          multiClusterConfig.replace(
            "contexts:\n",
            "contexts:\n- context:\n    cluster: some-current-context-cluster\n    user: some-user\n  name: some-added-context\n",
          ),
        );

        rendered.getByText("Delete Context").click();
        await waitFor(() => expect(rendered.queryByTestId("delete-cluster-dialog")).not.toBeInTheDocument());
      });

      it("removes the context of the cluster in main, under a lock, and keeps the change", async () => {
        const written = yaml.load(await builder.mainDi.inject(readFileInjectable)("./temp-kube-config")) as {
          contexts: { name: string }[];
          "current-context": string;
        };

        expect(written.contexts.map((context) => context.name)).toEqual(["some-added-context", "some-current-context"]);
        expect(written["current-context"]).toBe("some-current-context");
        expect(lockEvents).toEqual(["lock ./temp-kube-config", "release ./temp-kube-config"]);
      });

      it("does not show an error", () => {
        expect(showErrorNotification).not.toHaveBeenCalled();
      });
    });

    describe("when the deletion is confirmed and the kubeconfig cannot be locked", () => {
      beforeEach(async () => {
        builder.mainDi.inject(clustersStateInjectable).set(nonCurrentCluster.id, nonCurrentCluster);
        lockError = new Error("some lock error");

        rendered.getByText("Delete Context").click();
        await waitFor(() => expect(rendered.queryByTestId("delete-cluster-dialog")).not.toBeInTheDocument());
      });

      it("shows the failure", () => {
        expect(showErrorNotification).toHaveBeenCalledWith(
          expect.stringMatching(/^Cannot remove cluster, failed to process config file\. .*some lock error/),
        );
      });

      it("keeps the cluster", () => {
        expect(builder.mainDi.inject(clustersStateInjectable).has(nonCurrentCluster.id)).toBe(true);
      });
    });
  });
});
