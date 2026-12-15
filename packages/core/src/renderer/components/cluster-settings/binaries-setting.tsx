/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { withInjectables } from "@ogre-tools/injectable-react";
import { runInAction } from "mobx";
import { observer } from "mobx-react";
import { useState } from "react";
import resolveTildeInjectable from "../../../common/path/resolve-tilde.injectable";
import openPathPickingDialogInjectable from "../../../features/path-picking-dialog/renderer/pick-paths.injectable";
import { Gutter } from "../gutter";
import { Input, InputValidators } from "../input";
import { SubTitle } from "../layout/sub-title";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPreferences } from "../../../common/cluster-types";
import type { ResolveTilde } from "../../../common/path/resolve-tilde.injectable";
import type { OpenPathPickingDialog } from "../../../features/path-picking-dialog/renderer/pick-paths.injectable";

export interface ClusterBinariesSettingProps {
  cluster: Cluster;
}

interface Dependencies {
  resolveTilde: ResolveTilde;
  openPathPickingDialog: OpenPathPickingDialog;
}

interface BinaryPathInputProps extends ClusterBinariesSettingProps, Dependencies {
  preference: keyof Pick<ClusterPreferences, "kubectlPath" | "helmPath">;
  binaryName: string;
  testId: string;
}

const BinaryPathInput = observer(
  ({ cluster, preference, binaryName, testId, resolveTilde, openPathPickingDialog }: BinaryPathInputProps) => {
    const [path, setPath] = useState(cluster.preferences[preference] ?? "");

    const commit = (value: string) => {
      const resolved = value.trim() ? resolveTilde(value.trim()) : "";

      setPath(resolved);
      runInAction(() => {
        cluster.preferences[preference] = resolved || undefined;
      });
    };

    const openFilePicker = () => {
      openPathPickingDialog({
        message: `Choose the ${binaryName} binary`,
        buttonLabel: "Pick",
        properties: ["openFile", "showHiddenFiles"],
        onPick: ([picked]) => commit(picked),
      });
    };

    return (
      <Input
        theme="round-black"
        data-testid={testId}
        value={path}
        placeholder="From the global preferences"
        validators={path ? InputValidators.isPath : undefined}
        onChange={setPath}
        onBlur={() => commit(path)}
        iconRight={
          <>
            {path && (
              <Icon
                material="close"
                title="Clear"
                onClick={() => commit("")}
                smallest
                style={{ marginRight: "var(--margin)" }}
              />
            )}
            <Icon material="folder" title="Pick from filesystem" onClick={openFilePicker} smallest />
          </>
        }
      />
    );
  },
);

const NonInjectedClusterBinariesSetting = (props: ClusterBinariesSettingProps & Dependencies) => (
  <>
    <section>
      <SubTitle title="Path to kubectl binary" />
      <BinaryPathInput {...props} preference="kubectlPath" binaryName="kubectl" testId="cluster-kubectl-path" />
      <small className="hint">
        The kubectl to run for this cluster, in place of the "Path to kubectl binary" preference and the kubectl matched
        to the cluster's version, which is then not downloaded. Leave it empty to use the global preferences. Reopen the
        terminals of this cluster after changing it.
      </small>
    </section>
    <Gutter />
    <section>
      <SubTitle title="Path to helm binary" />
      <BinaryPathInput {...props} preference="helmPath" binaryName="helm" testId="cluster-helm-path" />
      <small className="hint">
        The helm to run for this cluster, in place of the "Path to helm binary" preference. Leave it empty to use the
        global preference.
      </small>
    </section>
  </>
);

export const ClusterBinariesSetting = withInjectables<Dependencies, ClusterBinariesSettingProps>(
  NonInjectedClusterBinariesSetting,
  {
    getProps: (di, props) => ({
      ...props,
      resolveTilde: di.inject(resolveTildeInjectable),
      openPathPickingDialog: di.inject(openPathPickingDialogInjectable),
    }),
  },
);
