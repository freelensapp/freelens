/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import getDirnameOfPathInjectable from "../../common/path/get-dirname.injectable";
import bundledBinaryPathInjectable from "../../common/utils/bundled-binary-path.injectable";
import baseBundledBinariesDirectoryInjectable from "../../common/vars/base-bundled-binaries-dir.injectable";
import userPreferencesStateInjectable from "../../features/user-preferences/common/state.injectable";
import bundledKubectlBinaryPathInjectable from "../kubectl/bundled-binary-path.injectable";

import type { Cluster } from "../../common/cluster/cluster";
import type { Kubectl, KubectlProgressOptions } from "../kubectl/kubectl";
import type { KubeTools } from "./kube-tools";

export interface ResolveKubeTools {
  /**
   * The tools of a terminal opened outside any cluster: `kubectlBinariesPath`
   * when downloading kubectl is turned off and `helmBinariesPath`, else the
   * bundled binaries, and the bundled binaries directory appended to `PATH`.
   */
  withoutCluster(): KubeTools;
  /**
   * The tools of a cluster terminal: the kubectl of `kubectl`, created for the
   * cluster (see {@link Kubectl.getPath}), which may be downloaded, and the
   * cluster's own helm when its preferences name one, else helm as without a
   * cluster. The directory of the version-matched kubectl goes first
   * on `PATH` when that is the kubectl the cluster runs, and the bundled
   * binaries directory last.
   */
  forCluster(cluster: Cluster, kubectl: Kubectl, options?: KubectlProgressOptions): Promise<KubeTools>;
  /**
   * The helm to run: the cluster's own when its preferences name one, else the
   * "Path to helm binary" preference (`helmBinariesPath`), else the bundled helm.
   */
  helmPath(cluster?: Cluster): string;
}

const resolveKubeToolsInjectable = getInjectable({
  id: "resolve-kube-tools",

  instantiate: (di): ResolveKubeTools => {
    const state = di.inject(userPreferencesStateInjectable);
    const bundledKubectlBinaryPath = di.inject(bundledKubectlBinaryPathInjectable);
    // Not `helmBinaryPathInjectable`: that resolves the preference once, when
    // the injectable is instantiated, and a terminal opened after the user
    // changed it would still get the previous binary.
    const bundledHelmBinaryPath = di.inject(bundledBinaryPathInjectable, "helm");
    const baseBundledBinariesDirectory = di.inject(baseBundledBinariesDirectoryInjectable);
    const getDirnameOfPath = di.inject(getDirnameOfPathInjectable);

    const helmPath = (cluster?: Cluster) =>
      cluster?.preferences.helmPath || state.helmBinariesPath || bundledHelmBinaryPath;

    return {
      withoutCluster: () => ({
        // The preference is greyed out while downloading is turned on, and
        // Freelens ignores it then, so the same goes here.
        kubectlPath: (!state.downloadKubectlBinaries && state.kubectlBinariesPath) || bundledKubectlBinaryPath,
        helmPath: helmPath(),
        pathPrefix: [],
        pathSuffix: [baseBundledBinariesDirectory],
      }),
      forCluster: async (cluster, kubectl, options) => {
        const kubectlPath = await kubectl.getPath(options);
        const versionMatchedPath = kubectl.getVersionMatchedPath();

        return {
          kubectlPath,
          helmPath: helmPath(cluster),
          pathPrefix:
            state.downloadKubectlBinaries && kubectlPath === versionMatchedPath
              ? [getDirnameOfPath(versionMatchedPath)]
              : [],
          pathSuffix: [baseBundledBinariesDirectory],
        };
      },
      helmPath,
    };
  },
});

export default resolveKubeToolsInjectable;
