/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../common/cluster/cluster";
import { ClusterProxySetting } from "../../../../renderer/components/cluster-settings/proxy-setting";
import { renderFor } from "../../../../renderer/components/test-utils/renderFor";
import { getDiForUnitTesting } from "../../../../renderer/getDiForUnitTesting";
import requestProxyPasswordInjectable from "../request-proxy-password.injectable";

import type { Mock } from "vitest";

import type { DiRender } from "../../../../renderer/components/test-utils/renderFor";
import type { SecretResponse } from "../../../address-bound-secrets/common/secret-status";

const owner = { kind: "cluster", clusterId: "some-cluster-id" };
const url = "http://user@proxy.example.com:8080";

describe("the fields of an HTTP proxy", () => {
  let render: DiRender;
  let request: Mock;
  let response: SecretResponse;

  const open = async (httpsProxy?: string) => {
    const cluster = new Cluster({
      contextName: "some-context",
      id: "some-cluster-id",
      kubeConfigPath: "/some/path",
      preferences: { httpsProxy },
    });
    const dom = render(<ClusterProxySetting cluster={cluster} />);

    return {
      cluster,
      dom,
      urlInput: (await dom.findByTestId("http-proxy-url")) as HTMLInputElement,
      passwordInput: (await dom.findByTestId("http-proxy-password")) as HTMLInputElement,
    };
  };

  const type = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };

  beforeEach(() => {
    const di = getDiForUnitTesting();

    response = { status: "fulfilled", isAvailable: true, isStored: false };
    request = vi.fn(async () => response);
    di.override(requestProxyPasswordInjectable, () => request);
    render = renderFor(di);
  });

  it("moves the password of a pasted URL to its own field, and saves the URL without it", async () => {
    const { cluster, urlInput, passwordInput } = await open();

    response = { status: "fulfilled", isAvailable: true, isStored: true };
    type(urlInput, "http://user:p%40ss@proxy.example.com:8080");

    await waitFor(() => expect(cluster.preferences.httpsProxy).toBe(url));
    expect(request).toHaveBeenCalledWith({ operation: "set", owner, url, password: "p@ss" });
    expect(urlInput.value).toBe(url);
    await waitFor(() => expect(passwordInput.placeholder).toContain("The password is stored"));
    expect(passwordInput.value).toBe("");
  });

  it("does not save a URL whose password cannot be stored, and says why", async () => {
    const { cluster, dom, urlInput } = await open(url);

    response = { status: "rejected", message: "No secret store" };
    type(urlInput, "http://user:secret@other.example.com:8080");

    expect((await dom.findByRole("alert")).textContent).toContain("No secret store. The URL is not saved");
    expect(cluster.preferences.httpsProxy).toBe(url);
  });

  it("stores a password that is typed into its field, with the spaces around it", async () => {
    const { cluster, passwordInput } = await open(url);

    type(passwordInput, " p@ss ");

    await waitFor(() => expect(passwordInput.value).toBe(""));
    expect(request).toHaveBeenCalledWith({ operation: "set", owner, url, password: " p@ss " });
    expect(cluster.preferences.httpsProxy).toBe(url);
  });

  it("removes the password when the URL is cleared", async () => {
    const { cluster, urlInput } = await open(url);

    type(urlInput, "");

    expect(cluster.preferences.httpsProxy).toBe("");
    expect(request).toHaveBeenCalledWith({ operation: "delete", owner });
  });

  it("does not touch the settings when nothing was changed", async () => {
    const { cluster, urlInput } = await open("http://user:secret@proxy.example.com:8080");

    fireEvent.blur(urlInput);

    expect(cluster.preferences.httpsProxy).toBe("http://user:secret@proxy.example.com:8080");
  });

  describe("when the password is in the settings, as the system has no secret store", () => {
    const urlWithPassword = "http://user:p%40ss@proxy.example.com:8080";

    beforeEach(() => {
      response = { status: "fulfilled", isAvailable: false, isStored: false };
    });

    it("says that it is not encrypted, and does not show it", async () => {
      const { dom, urlInput, passwordInput } = await open(urlWithPassword);

      expect(await dom.findByText(/This system has no secret store/)).toBeDefined();
      expect(dom.getByTestId("http-proxy-password-not-encrypted")).toBeDefined();
      expect(urlInput.value).toBe(url);
      expect(passwordInput.disabled).toBe(true);
      expect(dom.container.innerHTML).not.toContain("p%40ss");
    });

    it.each([
      ["stays with its proxy", "http://other@proxy.example.com:8080", "http://other:p%40ss@proxy.example.com:8080"],
      ["does not go to another proxy", "http://user@other.example.com", "http://user@other.example.com"],
    ])("%s when the URL is changed", async (_, typed, saved) => {
      const { cluster, urlInput } = await open(urlWithPassword);

      type(urlInput, typed);

      expect(cluster.preferences.httpsProxy).toBe(saved);
    });

    it("is removed from the settings on request", async () => {
      const { cluster, dom } = await open(urlWithPassword);

      fireEvent.click(await dom.findByTestId("http-proxy-password-remove"));

      expect(cluster.preferences.httpsProxy).toBe(url);
      expect(request).toHaveBeenCalledWith({ operation: "delete", owner });
    });
  });
});
