/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { ClusterBinariesSetting } from "../binaries-setting";

import type { DiRender } from "../../test-utils/renderFor";

describe("ClusterBinariesSetting", () => {
  let render: DiRender;
  let cluster: Cluster;

  beforeEach(() => {
    render = renderFor(getDiForUnitTesting());
    cluster = new Cluster({
      contextName: "some-context-name",
      id: "some-cluster-id",
      kubeConfigPath: "/some/path",
      preferences: {
        kubectlPath: "/opt/kubectl-1.16/kubectl",
      },
    });
  });

  it("shows the cluster's own paths, and the global preferences where it has none", async () => {
    const dom = render(<ClusterBinariesSetting cluster={cluster} />);

    expect(((await dom.findByTestId("cluster-kubectl-path")) as HTMLInputElement).value).toBe(
      "/opt/kubectl-1.16/kubectl",
    );
    expect(((await dom.findByTestId("cluster-helm-path")) as HTMLInputElement).placeholder).toBe(
      "From the global preferences",
    );
  });

  it("saves a path when the field loses focus", async () => {
    const dom = render(<ClusterBinariesSetting cluster={cluster} />);
    const helmPath = await dom.findByTestId("cluster-helm-path");

    fireEvent.change(helmPath, { target: { value: "  /opt/helm-3.6/helm " } });
    fireEvent.blur(helmPath);

    expect(cluster.preferences.helmPath).toBe("/opt/helm-3.6/helm");
  });

  it("clears the preference when the field is emptied, so the global preferences apply again", async () => {
    const dom = render(<ClusterBinariesSetting cluster={cluster} />);
    const kubectlPath = await dom.findByTestId("cluster-kubectl-path");

    fireEvent.change(kubectlPath, { target: { value: "" } });
    fireEvent.blur(kubectlPath);

    expect(cluster.preferences.kubectlPath).toBeUndefined();
  });
});
