/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import showDetailsInjectable from "../../../renderer/components/kube-detail-params/show-details.injectable";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";

import type { KubeApi } from "@freelensapp/kube-api";
import type { KubeObject } from "@freelensapp/kube-object";

import type { RenderResult } from "@testing-library/react";

import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";

const path = "/api/some-api-version/namespaces/some-namespace/some-kind/some-name";

const forbiddenMessage =
  'some-kind "some-name" is forbidden: User "someone" cannot get resource "some-kind" in API group "" in the namespace "some-namespace"';

// What a GET answered 403 rejects with: the body of the response as it is, not an Error.
const forbiddenStatus = {
  kind: "Status",
  apiVersion: "v1",
  metadata: {},
  status: "Failure",
  message: forbiddenMessage,
  reason: "Forbidden",
  details: { name: "some-name", kind: "some-kind" },
  code: 403,
};

describe("details of a kube object that fails to load", () => {
  let rendered: RenderResult;
  let loadFromPath: ReturnType<typeof vi.fn<(path: string) => Promise<KubeObject>>>;
  let showDetails: (path: string) => void;

  beforeEach(async () => {
    const builder = getApplicationBuilder();

    builder.setEnvironmentToClusterFrame();
    loadFromPath = vi.fn<(path: string) => Promise<KubeObject>>();

    builder.afterWindowStart(({ windowDi }) => {
      const apiManager = windowDi.inject(apiManagerInjectable);
      const api = {
        apiBase: "/api/some-api-version/some-kind",
      } as Partial<KubeApi<KubeObject>> as KubeApi<KubeObject>;
      const store = {
        api,
        loadFromPath,
        getByPath() {},
      } as Partial<KubeObjectStore<KubeObject>> as KubeObjectStore<KubeObject>;

      apiManager.registerApi(api);
      apiManager.registerStore(store);
    });

    rendered = await builder.render();
    showDetails = builder.applicationWindow.only.di.inject(showDetailsInjectable);
  });

  it.each([
    {
      failure: "the Status of an object the user may not read",
      error: forbiddenStatus,
      shown: forbiddenMessage,
    },
    {
      failure: "the error of an object that does not exist",
      error: new JsonApiErrorParsed({ code: 404, message: 'some-kind "some-name" not found' }, [
        'some-kind "some-name" not found',
      ]),
      shown: 'some-kind "some-name" not found',
    },
    {
      failure: "an Error",
      error: new Error("Failed to load item from kube"),
      shown: "Failed to load item from kube",
    },
    {
      failure: "an Error whose cause is a Status",
      error: new Error("Failed to load /api/some-api-version/some-kind", { cause: forbiddenStatus }),
      shown: `Failed to load /api/some-api-version/some-kind: ${forbiddenMessage}`,
    },
    {
      failure: "a text, such as the body a proxy answers 403 with",
      error: "Forbidden by the proxy",
      shown: "Forbidden by the proxy",
    },
  ])("shows the reason when loading rejects with $failure", async ({ error, shown }) => {
    loadFromPath.mockRejectedValue(error);

    await act(async () => {
      showDetails(path);
    });

    expect(rendered.getByText("Resource loading has failed:").textContent).toBe(`Resource loading has failed:${shown}`);
  });
});
