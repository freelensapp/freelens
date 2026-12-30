/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { fireEvent, waitFor } from "@testing-library/react";
import selectEvent from "react-select-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import requestExternalPrometheusSecretInjectable from "../../../../features/cluster/external-prometheus-secret/renderer/request-external-prometheus-secret.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { ExternalPrometheusAuthSetting } from "../external-prometheus-auth";

import type { Mock } from "vitest";

import type { ExternalPrometheusAuth } from "../../../../common/cluster-types";
import type { ExternalPrometheusSecretResponse } from "../../../../features/cluster/external-prometheus-secret/common/channel";
import type { DiRender } from "../../test-utils/renderFor";

const clusterId = "some-cluster-id";
const externalUrl = "https://mimir.example.com";

describe("ExternalPrometheusAuthSetting", () => {
  let render: DiRender;
  let request: Mock;
  let response: ExternalPrometheusSecretResponse;

  const clusterWith = (externalAuth?: ExternalPrometheusAuth, url = externalUrl) =>
    new Cluster({
      contextName: "some-context",
      id: clusterId,
      kubeConfigPath: "/some/path",
      preferences: { prometheus: { namespace: "", service: "", port: 0, prefix: "", externalUrl: url, externalAuth } },
    });

  const selectType = async (dom: ReturnType<typeof render>, label: string) =>
    // The menu of the select is in a portal on document.body.
    selectEvent.select(dom.container.querySelector<HTMLElement>("#cluster-prometheus-external-auth-input")!, label, {
      container: document.body,
    });

  const findSecretInput = async (dom: ReturnType<typeof render>) =>
    (await dom.findByTestId("cluster-prometheus-external-secret")) as HTMLInputElement;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    response = { status: "fulfilled", isAvailable: true, isStored: false };
    request = vi.fn(async () => response);
    di.override(requestExternalPrometheusSecretInjectable, () => request);
    render = renderFor(di);
  });

  it("sends the token to main when it is typed, and keeps it out of the settings", async () => {
    const cluster = clusterWith();
    const dom = render(<ExternalPrometheusAuthSetting cluster={cluster} />);

    expect(dom.queryByTestId("cluster-prometheus-external-secret")).toBeNull();

    await selectType(dom, "Bearer token");

    const input = await findSecretInput(dom);

    expect(input.type).toBe("password");

    response = { status: "fulfilled", isAvailable: true, isStored: true };
    fireEvent.change(input, { target: { value: " s3cret " } });
    fireEvent.blur(input);

    await waitFor(() => expect(input.value).toBe(""));

    expect(request).toHaveBeenCalledWith({ operation: "set", clusterId, externalUrl, secret: "s3cret" });
    expect(input.placeholder).toContain("The token is stored");
    expect(cluster.preferences.prometheus?.externalAuth).toEqual({ type: "bearer" });
    expect(JSON.stringify(cluster.preferences)).not.toContain("s3cret");
  });

  it("stores the user name in the settings", async () => {
    const cluster = clusterWith({ type: "basic", username: "" });
    const dom = render(<ExternalPrometheusAuthSetting cluster={cluster} />);
    const input = await dom.findByPlaceholderText("User name");

    fireEvent.change(input, { target: { value: "reader" } });
    fireEvent.blur(input);

    expect(cluster.preferences.prometheus?.externalAuth).toEqual({ type: "basic", username: "reader" });
  });

  it.each(["No authentication", "User name and password"])(
    "removes the stored token when %s is chosen",
    async (label) => {
      const dom = render(<ExternalPrometheusAuthSetting cluster={clusterWith({ type: "bearer" })} />);

      await selectType(dom, label);

      expect(request).toHaveBeenCalledWith({ operation: "delete", clusterId });
    },
  );

  it("takes no secret when the system has no secret store", async () => {
    response = { status: "fulfilled", isAvailable: false, isStored: false };

    const dom = render(<ExternalPrometheusAuthSetting cluster={clusterWith({ type: "bearer" })} />);

    expect(await dom.findByText(/This system has no secret store/)).toBeDefined();
    expect((await findSecretInput(dom)).disabled).toBe(true);
  });

  it("keeps what was typed and shows why, when it cannot be stored", async () => {
    const dom = render(<ExternalPrometheusAuthSetting cluster={clusterWith({ type: "bearer" })} />);
    const input = await findSecretInput(dom);

    response = { status: "rejected", message: "some failure" };
    fireEvent.change(input, { target: { value: "s3cret" } });
    fireEvent.blur(input);

    expect((await dom.findByRole("alert")).textContent).toBe("some failure");
    expect(input.value).toBe("s3cret");
  });

  it.each([
    ["http://mimir.example.com", true],
    [externalUrl, false],
  ])("says for %s whether the token goes in clear text: %s", async (url, isWarned) => {
    const dom = render(<ExternalPrometheusAuthSetting cluster={clusterWith({ type: "bearer" }, url)} />);

    await dom.findByTestId("cluster-prometheus-external-secret");
    expect(dom.queryByText(/goes over the network in clear text/) !== null).toBe(isWarned);
  });
});
