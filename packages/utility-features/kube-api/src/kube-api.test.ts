/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import asyncFn from "@async-fn/vitest";
import { Deployment, Pod } from "@freelensapp/kube-object";
import { flushPromises } from "@freelensapp/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeploymentApi, NamespaceApi, PodApi } from "./endpoints";
import { KubeJsonApi } from "./kube-json-api";
import { createMockResponseFromStream, createMockResponseFromString, MockResponseStream } from "./mock-responses";

import type { Fetch as JsonApiFetch } from "@freelensapp/json-api";
import type { KubeJsonApiData, KubeJsonApiDataFor } from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";

import type { AsyncFnMock } from "@async-fn/vitest";
import type { MockedFunction } from "vitest";

import type { KubeApiWatchCallback } from "./kube-api";
import type { IKubeWatchEvent } from "./kube-watch-event";

describe("KubeApi", () => {
  let fetchMock: AsyncFnMock<JsonApiFetch>;
  let logger: Logger;
  let kubeJsonApi: KubeJsonApi;

  beforeEach(() => {
    fetchMock = asyncFn();

    logger = {
      debug: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      silly: vi.fn(),
      warn: vi.fn(),
    };

    kubeJsonApi = new KubeJsonApi(
      {
        fetch: fetchMock,
        logger,
      },
      {
        apiBase: "/api-kube",
        serverAddress: "http://127.0.0.1:9999",
      },
      {
        headers: {
          "content-type": "application/json",
        },
      },
    );
  });

  describe("pod logs", () => {
    it.each([false, true])("fetches logs with an optional abort signal (provided: %s)", async (withSignal) => {
      const api = new PodApi({
        logDebug: vi.fn(),
        logError: vi.fn(),
        logInfo: vi.fn(),
        logWarn: vi.fn(),
        maybeKubeApi: kubeJsonApi,
      });
      const controller = new AbortController();
      const signal = withSignal ? controller.signal : undefined;
      const logs = api.getLogs({ name: "test", namespace: "default" }, { container: "app" }, signal);
      await flushPromises();

      const url = "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/test/log?container=app";
      expect(fetchMock.mock.lastCall?.[0]).toBe(url);
      expect(fetchMock.mock.lastCall?.[1]?.signal).toBe(signal);

      await fetchMock.resolve(createMockResponseFromString(url, "log line"));
      expect(await logs).toBe("log line");
    });

    it("returns a log line that looks like JSON as text, by the text/plain the API server sends logs with", async () => {
      const api = new PodApi({
        logDebug: vi.fn(),
        logError: vi.fn(),
        logInfo: vi.fn(),
        logWarn: vi.fn(),
        maybeKubeApi: kubeJsonApi,
      });
      const logs = api.getLogs({ name: "test", namespace: "default" }, { container: "app" });
      await flushPromises();

      const url = "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/test/log?container=app";
      const line = '{"level":"info","msg":"started"}\n';

      await fetchMock.resolve(createMockResponseFromString(url, line, 200, { "content-type": "text/plain" }));
      expect(await logs).toBe(line);
    });

    it("leaves undefined and null query values out of the URL", async () => {
      const api = new PodApi({
        logDebug: vi.fn(),
        logError: vi.fn(),
        logInfo: vi.fn(),
        logWarn: vi.fn(),
        maybeKubeApi: kubeJsonApi,
      });
      const logs = api.getLogs(
        { name: "test", namespace: "default" },
        { container: "app", tailLines: 1000, timestamps: undefined, previous: null as never },
      );
      await flushPromises();

      const url = "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/test/log?container=app&tailLines=1000";
      expect(fetchMock.mock.lastCall?.[0]).toBe(url);

      await fetchMock.resolve(createMockResponseFromString(url, "log line"));
      expect(await logs).toBe("log line");
    });
  });

  describe("query parameters", () => {
    it("keeps false and zero values", async () => {
      const request = kubeJsonApi.getResponse("/api/v1/pods", {
        query: { watch: false, limit: 0, labelSelector: undefined },
      });
      await flushPromises();

      const url = "http://127.0.0.1:9999/api-kube/api/v1/pods?watch=false&limit=0";
      expect(fetchMock.mock.lastCall?.[0]).toBe(url);

      await fetchMock.resolve(createMockResponseFromString(url, "{}"));
      await request;
    });

    it("adds no query string when every value is undefined", async () => {
      const request = kubeJsonApi.get("/api/v1/pods", { query: { watch: undefined } });
      await flushPromises();

      const url = "http://127.0.0.1:9999/api-kube/api/v1/pods";
      expect(fetchMock.mock.lastCall?.[0]).toBe(url);

      await fetchMock.resolve(createMockResponseFromString(url, "{}"));
      await request;
    });

    it("adds no question mark to a listing URL when every value is undefined", () => {
      const api = new PodApi({
        logDebug: vi.fn(),
        logError: vi.fn(),
        logInfo: vi.fn(),
        logWarn: vi.fn(),
        maybeKubeApi: kubeJsonApi,
      });

      expect(api.getUrl({ namespace: "default" }, { resourceVersion: undefined })).toBe(
        "/api/v1/namespaces/default/pods",
      );
    });
  });

  describe("patching deployments", () => {
    let api: DeploymentApi;

    beforeEach(() => {
      api = new DeploymentApi({
        logDebug: vi.fn(),
        logError: vi.fn(),
        logInfo: vi.fn(),
        logWarn: vi.fn(),
        maybeKubeApi: kubeJsonApi,
      });
    });

    describe("when patching a resource without providing a strategy", () => {
      let patchRequest: Promise<Deployment | null>;

      beforeEach(async () => {
        patchRequest = api.patch(
          { name: "test", namespace: "default" },
          {
            spec: { replicas: 2 },
          },
        );

        // This is needed because of how JS promises work
        await flushPromises();
      });

      it("requests a patch using strategic merge", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test",
          {
            headers: {
              "content-type": "application/strategic-merge-patch+json",
            },
            method: "PATCH",
            body: JSON.stringify({ spec: { replicas: 2 } }),
          },
        ]);
      });

      describe("when the patch request resolves with data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test",
              JSON.stringify({
                apiVersion: "v1",
                kind: "Deployment",
                metadata: {
                  name: "test",
                  namespace: "default",
                  resourceVersion: "1",
                  uid: "12345",
                },
                spec: {
                  replicas: 2,
                },
              }),
            ),
          );
        });

        it("resolves the patch call", async () => {
          expect(await patchRequest).toBeInstanceOf(Deployment);
        });
      });
    });

    describe("when patching a resource using json patch", () => {
      let patchRequest: Promise<Deployment | null>;

      beforeEach(async () => {
        patchRequest = api.patch(
          { name: "test", namespace: "default" },
          [{ op: "replace", path: "/spec/replicas", value: 2 }],
          "json",
        );

        // This is needed because of how JS promises work
        await flushPromises();
      });

      it("requests a patch using json merge", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test",
          {
            headers: {
              "content-type": "application/json-patch+json",
            },
            method: "PATCH",
            body: JSON.stringify([{ op: "replace", path: "/spec/replicas", value: 2 }]),
          },
        ]);
      });

      describe("when the patch request resolves with data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test",
              JSON.stringify({
                apiVersion: "v1",
                kind: "Deployment",
                metadata: {
                  name: "test",
                  namespace: "default",
                  resourceVersion: "1",
                  uid: "12345",
                },
                spec: {
                  replicas: 2,
                },
              }),
            ),
          );
        });

        it("resolves the patch call", async () => {
          expect(await patchRequest).toBeInstanceOf(Deployment);
        });
      });
    });

    describe("when patching a resource using merge patch", () => {
      let patchRequest: Promise<Deployment | null>;

      beforeEach(async () => {
        patchRequest = api.patch(
          { name: "test", namespace: "default" },
          { metadata: { annotations: { provisioned: "True" } } },
          "merge",
        );

        // This is needed because of how JS promises work
        await flushPromises();
      });

      it("requests a patch using json merge", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test",
          {
            headers: {
              "content-type": "application/merge-patch+json",
            },
            method: "PATCH",
            body: JSON.stringify({ metadata: { annotations: { provisioned: "True" } } }),
          },
        ]);
      });

      describe("when the patch request resolves with data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/apis/apps/v1/namespaces/default/deployments/test",
              JSON.stringify({
                apiVersion: "v1",
                kind: "Deployment",
                metadata: {
                  name: "test",
                  namespace: "default",
                  resourceVersion: "1",
                  uid: "12345",
                  annotations: {
                    provisioned: "True",
                  },
                },
              }),
            ),
          );
        });

        it("resolves the patch call", async () => {
          expect(await patchRequest).toBeInstanceOf(Deployment);
        });
      });
    });
  });

  describe("deleting pods (namespace scoped resource)", () => {
    let api: PodApi;

    beforeEach(() => {
      api = new PodApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
    });

    describe("when deleting by just name", () => {
      let deleteRequest: Promise<KubeJsonApiData>;

      beforeEach(async () => {
        deleteRequest = api.delete({ name: "foo" });

        // This is required for how JS promises work
        await flushPromises();
      });

      it("requests deleting pod in default namespace", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo?propagationPolicy=Background",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "DELETE",
          },
        ]);
      });

      describe("when request resolves", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo?propagationPolicy=Background"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo?propagationPolicy=Background",
              "{}",
            ),
          );
        });

        it("resolves the call", async () => {
          expect(await deleteRequest).toBeDefined();
        });
      });
    });

    describe("when deleting by name and empty namespace", () => {
      let deleteRequest: Promise<KubeJsonApiData>;

      beforeEach(async () => {
        deleteRequest = api.delete({ name: "foo", namespace: "" });

        // This is required for how JS promises work
        await flushPromises();
      });

      it("requests deleting pod in default namespace", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo?propagationPolicy=Background",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "DELETE",
          },
        ]);
      });

      describe("when request resolves", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo?propagationPolicy=Background"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo?propagationPolicy=Background",
              "{}",
            ),
          );
        });

        it("resolves the call", async () => {
          expect(await deleteRequest).toBeDefined();
        });
      });
    });

    describe("when deleting by name and namespace", () => {
      let deleteRequest: Promise<KubeJsonApiData>;

      beforeEach(async () => {
        deleteRequest = api.delete({ name: "foo", namespace: "test" });

        // This is required for how JS promises work
        await flushPromises();
      });

      it("requests deleting pod in given namespace", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/test/pods/foo?propagationPolicy=Background",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "DELETE",
          },
        ]);
      });

      describe("when request resolves", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/test/pods/foo?propagationPolicy=Background"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/test/pods/foo?propagationPolicy=Background",
              "{}",
            ),
          );
        });

        it("resolves the call", async () => {
          expect(await deleteRequest).toBeDefined();
        });
      });
    });

    describe("when deleting with finalizers", () => {
      const podUrl = "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foo";
      let deleteRequest: Promise<KubeJsonApiData>;

      beforeEach(async () => {
        deleteRequest = api.deleteWithFinalizers({ name: "foo", namespace: "default" });

        // This is required for how JS promises work
        await flushPromises();
      });

      it("clears the finalizers with a JSON merge patch", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          podUrl,
          {
            headers: {
              "content-type": "application/merge-patch+json",
            },
            method: "PATCH",
            body: JSON.stringify({ metadata: { finalizers: [] } }),
          },
        ]);
      });

      describe("when the patch request resolves", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            [podUrl],
            createMockResponseFromString(
              podUrl,
              JSON.stringify({
                apiVersion: "v1",
                kind: "Pod",
                metadata: {
                  name: "foo",
                  namespace: "default",
                  resourceVersion: "1",
                  uid: "12345",
                  finalizers: [],
                },
              }),
            ),
          );
        });

        it("force deletes the pod", () => {
          expect(fetchMock.mock.lastCall).toMatchObject([
            `${podUrl}?propagationPolicy=Background`,
            {
              method: "DELETE",
              body: JSON.stringify({
                kind: "DeleteOptions",
                apiVersion: "v1",
                gracePeriodSeconds: 0,
                propagationPolicy: "Background",
              }),
            },
          ]);
        });

        it("resolves the call", async () => {
          await fetchMock.resolveSpecific(
            [`${podUrl}?propagationPolicy=Background`],
            createMockResponseFromString(`${podUrl}?propagationPolicy=Background`, "{}"),
          );

          expect(await deleteRequest).toBeDefined();
        });
      });
    });
  });

  describe("deleting namespaces (cluster scoped resource)", () => {
    let api: NamespaceApi;

    beforeEach(() => {
      api = new NamespaceApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
    });

    describe("when deleting by just name", () => {
      let deleteRequest: Promise<KubeJsonApiData>;

      beforeEach(async () => {
        deleteRequest = api.delete({ name: "foo" });

        // This is required for how JS promises work
        await flushPromises();
      });

      it("requests deleting Namespace without namespace", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/foo?propagationPolicy=Background",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "DELETE",
          },
        ]);
      });

      describe("when request resolves", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/foo?propagationPolicy=Background"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/foo?propagationPolicy=Background",
              "{}",
            ),
          );
        });

        it("resolves the call", async () => {
          expect(await deleteRequest).toBeDefined();
        });
      });
    });

    describe("when deleting by name and empty namespace", () => {
      let deleteRequest: Promise<KubeJsonApiData>;

      beforeEach(async () => {
        deleteRequest = api.delete({ name: "foo", namespace: "" });

        // This is required for how JS promises work
        await flushPromises();
      });

      it("requests deleting Namespace without namespace", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/foo?propagationPolicy=Background",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "DELETE",
          },
        ]);
      });

      describe("when request resolves", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/foo?propagationPolicy=Background"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/foo?propagationPolicy=Background",
              "{}",
            ),
          );
        });

        it("resolves the call", async () => {
          expect(await deleteRequest).toBeDefined();
        });
      });
    });
  });

  describe("watching pods", () => {
    let api: PodApi;
    let stream: MockResponseStream;

    beforeEach(() => {
      api = new PodApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
      stream = new MockResponseStream();
    });

    afterEach(() => {
      stream.end();
      stream.destroy();
    });

    describe("when watching in a namespace", () => {
      let stopWatch: () => void;
      let callback: MockedFunction<KubeApiWatchCallback>;

      beforeEach(async () => {
        callback = vi.fn();
        stopWatch = api.watch({
          namespace: "kube-system",
          callback,
        });

        await flushPromises();
      });

      afterEach(async () => {
        stopWatch();
      });

      it("requests the watch", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=600",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "GET",
          },
        ]);
      });

      describe("when the request resolves with a stream", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ([url, init]) => {
              const isMatch =
                url === "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=600";

              if (isMatch) {
                init?.signal?.addEventListener("abort", () => {
                  stream.destroy();
                });
              }

              return isMatch;
            },
            createMockResponseFromStream(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=600",
              stream,
            ),
          );
        });

        describe("when some data comes back on the stream", () => {
          beforeEach(async () => {
            stream.push(
              `${JSON.stringify({
                type: "ADDED",
                object: {
                  apiVersion: "v1",
                  kind: "Pod",
                  metadata: {
                    name: "foobar",
                    namespace: "kube-system",
                    resourceVersion: "1",
                    uid: "123456",
                  },
                },
              } as IKubeWatchEvent<KubeJsonApiDataFor<Pod>>)}\n`,
            );

            // The body is a `ReadableStream`, so the watch reads it a chunk at
            // a time off the microtask queue rather than on a sync `data` event.
            await flushPromises();
          });

          it("calls the callback with the data", () => {
            expect(callback).toBeCalledWith(
              {
                type: "ADDED",
                object: {
                  apiVersion: "v1",
                  kind: "Pod",
                  metadata: {
                    name: "foobar",
                    namespace: "kube-system",
                    resourceVersion: "1",
                    selfLink: "/api/v1/namespaces/kube-system/pods/foobar",
                    uid: "123456",
                  },
                },
              },
              null,
            );
          });

          describe("when stopping the watch", () => {
            beforeEach(() => {
              stopWatch();
            });

            it("closes the stream", () => {
              expect(stream.destroyed).toBe(true);
            });
          });
        });
      });
    });

    describe("when watching in a namespace with an abort controller provided", () => {
      let callback: MockedFunction<KubeApiWatchCallback>;
      let abortController: AbortController;

      beforeEach(async () => {
        callback = vi.fn();
        abortController = new AbortController();
        api.watch({
          namespace: "kube-system",
          callback,
          abortController,
        });

        await flushPromises();
      });

      it("requests the watch", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=600",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "GET",
          },
        ]);
      });

      describe("when the request resolves with a stream", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ([url, init]) => {
              const isMatch =
                url === "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=600";

              if (isMatch) {
                init?.signal?.addEventListener("abort", () => {
                  stream.destroy();
                });
              }

              return isMatch;
            },
            createMockResponseFromStream(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=600",
              stream,
            ),
          );
        });

        describe("when some data comes back on the stream", () => {
          beforeEach(async () => {
            stream.push(
              `${JSON.stringify({
                type: "ADDED",
                object: {
                  apiVersion: "v1",
                  kind: "Pod",
                  metadata: {
                    name: "foobar",
                    namespace: "kube-system",
                    resourceVersion: "1",
                    uid: "123456",
                  },
                },
              } as IKubeWatchEvent<KubeJsonApiDataFor<Pod>>)}\n`,
            );

            // The body is a `ReadableStream`, so the watch reads it a chunk at
            // a time off the microtask queue rather than on a sync `data` event.
            await flushPromises();
          });

          it("calls the callback with the data", () => {
            expect(callback).toBeCalledWith(
              {
                type: "ADDED",
                object: {
                  apiVersion: "v1",
                  kind: "Pod",
                  metadata: {
                    name: "foobar",
                    namespace: "kube-system",
                    resourceVersion: "1",
                    selfLink: "/api/v1/namespaces/kube-system/pods/foobar",
                    uid: "123456",
                  },
                },
              },
              null,
            );
          });

          describe("when stopping the watch via the controller", () => {
            beforeEach(() => {
              abortController.abort();
            });

            it("closes the stream", () => {
              expect(stream.destroyed).toBe(true);
            });
          });
        });
      });
    });

    describe("when watching in a namespace with a timeout", () => {
      let stopWatch: () => void;
      let callback: MockedFunction<KubeApiWatchCallback>;

      beforeEach(async () => {
        callback = vi.fn();
        stopWatch = api.watch({
          namespace: "kube-system",
          callback,
          timeout: 60,
        });

        await flushPromises();
      });

      it("requests the watch", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=60",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "GET",
          },
        ]);
      });

      describe("when the request resolves with a stream", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ([url, init]) => {
              const isMatch =
                url === "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=60";

              if (isMatch) {
                init?.signal?.addEventListener("abort", () => {
                  stream.destroy();
                });
              }

              return isMatch;
            },
            createMockResponseFromStream(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=60",
              stream,
            ),
          );
        });

        describe("when some data comes back on the stream", () => {
          beforeEach(async () => {
            stream.push(
              `${JSON.stringify({
                type: "ADDED",
                object: {
                  apiVersion: "v1",
                  kind: "Pod",
                  metadata: {
                    name: "foobar",
                    namespace: "kube-system",
                    resourceVersion: "1",
                    uid: "123456",
                  },
                },
              } as IKubeWatchEvent<KubeJsonApiDataFor<Pod>>)}\n`,
            );

            // The body is a `ReadableStream`, so the watch reads it a chunk at
            // a time off the microtask queue rather than on a sync `data` event.
            await flushPromises();
          });

          it("calls the callback with the data", () => {
            expect(callback).toBeCalledWith(
              {
                type: "ADDED",
                object: {
                  apiVersion: "v1",
                  kind: "Pod",
                  metadata: {
                    name: "foobar",
                    namespace: "kube-system",
                    resourceVersion: "1",
                    selfLink: "/api/v1/namespaces/kube-system/pods/foobar",
                    uid: "123456",
                  },
                },
              },
              null,
            );
          });

          describe("when stopping the watch", () => {
            beforeEach(() => {
              stopWatch();
            });

            it("closes the stream", () => {
              expect(stream.destroyed).toBe(true);
            });
          });

          describe("when the watch ends", () => {
            beforeEach(() => {
              stream.end();
            });

            it("requests a new watch", () => {
              expect(fetchMock.mock.lastCall).toMatchObject([
                "http://127.0.0.1:9999/api-kube/api/v1/namespaces/kube-system/pods?watch=1&timeoutSeconds=60",
                {
                  headers: {
                    "content-type": "application/json",
                  },
                  method: "GET",
                },
              ]);
            });

            describe("when stopping the watch", () => {
              beforeEach(() => {
                stopWatch();
              });

              it("closes the stream", () => {
                expect(stream.destroyed).toBe(true);
              });
            });
          });
        });
      });
    });
  });

  describe("creating pods", () => {
    let api: PodApi;

    beforeEach(() => {
      api = new PodApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
    });

    describe("when creating a pod", () => {
      let createRequest: Promise<Pod | null>;

      beforeEach(async () => {
        createRequest = api.create(
          {
            name: "foobar",
            namespace: "default",
          },
          {
            metadata: {
              labels: {
                foo: "bar",
              },
            },
            spec: {
              containers: [
                {
                  name: "web",
                  image: "nginx",
                  ports: [
                    {
                      name: "web",
                      containerPort: 80,
                      protocol: "TCP",
                    },
                  ],
                },
              ],
            },
          },
        );

        // This is required because of how JS promises work
        await flushPromises();
      });

      it("should request to create a pod with full descriptor", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "POST",
            body: JSON.stringify({
              metadata: {
                labels: {
                  foo: "bar",
                },
                name: "foobar",
                namespace: "default",
              },
              spec: {
                containers: [
                  {
                    name: "web",
                    image: "nginx",
                    ports: [
                      {
                        name: "web",
                        containerPort: 80,
                        protocol: "TCP",
                      },
                    ],
                  },
                ],
              },
              kind: "Pod",
              apiVersion: "v1",
            }),
          },
        ]);
      });

      describe("when request resolves with data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods",
              JSON.stringify({
                kind: "Pod",
                apiVersion: "v1",
                metadata: {
                  name: "foobar",
                  namespace: "default",
                  labels: {
                    foo: "bar",
                  },
                  resourceVersion: "1",
                  uid: "123456798",
                },
                spec: {
                  containers: [
                    {
                      name: "web",
                      image: "nginx",
                      ports: [
                        {
                          name: "web",
                          containerPort: 80,
                          protocol: "TCP",
                        },
                      ],
                    },
                  ],
                },
              }),
            ),
          );
        });

        it("call should resolve in a Pod instance", async () => {
          expect(await createRequest).toBeInstanceOf(Pod);
        });
      });
    });
  });

  describe("updating pods", () => {
    let api: PodApi;

    beforeEach(() => {
      api = new PodApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
    });

    describe("when updating a pod", () => {
      let updateRequest: Promise<Pod | null>;

      beforeEach(async () => {
        updateRequest = api.update(
          {
            name: "foobar",
            namespace: "default",
          },
          {
            kind: "Pod",
            apiVersion: "v1",
            metadata: {
              labels: {
                foo: "bar",
              },
            },
            spec: {
              containers: [
                {
                  name: "web",
                  image: "nginx",
                  ports: [
                    {
                      name: "web",
                      containerPort: 80,
                      protocol: "TCP",
                    },
                  ],
                },
              ],
            },
          },
        );

        await flushPromises();
      });

      it("should request that the pod is updated", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foobar",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "PUT",
            body: JSON.stringify({
              kind: "Pod",
              apiVersion: "v1",
              metadata: {
                labels: {
                  foo: "bar",
                },
                name: "foobar",
                namespace: "default",
              },
              spec: {
                containers: [
                  {
                    name: "web",
                    image: "nginx",
                    ports: [
                      {
                        name: "web",
                        containerPort: 80,
                        protocol: "TCP",
                      },
                    ],
                  },
                ],
              },
            }),
          },
        ]);
      });

      describe("when the request resolves with data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foobar"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods/foobar",
              JSON.stringify({
                kind: "Pod",
                apiVersion: "v1",
                metadata: {
                  name: "foobar",
                  namespace: "default",
                  labels: {
                    foo: "bar",
                  },
                  resourceVersion: "1",
                  uid: "123456798",
                },
                spec: {
                  containers: [
                    {
                      name: "web",
                      image: "nginx",
                      ports: [
                        {
                          name: "web",
                          containerPort: 80,
                          protocol: "TCP",
                        },
                      ],
                    },
                  ],
                },
              }),
            ),
          );
        });

        it("the call should resolve to a Pod", async () => {
          expect(await updateRequest).toBeInstanceOf(Pod);
        });
      });
    });
  });

  describe("listing pods", () => {
    let api: PodApi;

    beforeEach(() => {
      api = new PodApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
    });

    describe("when listing pods with no descriptor", () => {
      let listRequest: Promise<Pod[] | null>;

      beforeEach(async () => {
        listRequest = api.list();

        await flushPromises();
      });

      it("should request that the pods from all namespaces", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "GET",
          },
        ]);
      });

      describe("when the request resolves with an empty PodList", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500",
              JSON.stringify({
                kind: "PodList",
                apiVersion: "v1",
                metadata: {},
                items: [],
              }),
            ),
          );
        });

        it("the call should resolve to an empty list", async () => {
          expect(await listRequest).toEqual([]);
        });
      });

      it("rejects when the request resolves with an items list that is not a Kubernetes list", async () => {
        const rejection = expect(listRequest).rejects.toThrow(
          "GET multiple request to /api/v1/pods returned not an array: null",
        );

        await fetchMock.resolveSpecific(
          ["http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500"],
          createMockResponseFromString(
            "http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500",
            JSON.stringify({ items: [] }),
          ),
        );
        await rejection;
      });

      it("rejects instead of resolving to an empty list when the request resolves with an empty body", async () => {
        const rejection = expect(listRequest).rejects.toThrow(
          "GET multiple request to /api/v1/pods returned not an array: null",
        );

        await fetchMock.resolveSpecific(
          ["http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500"],
          createMockResponseFromString("http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500", ""),
        );
        await rejection;
      });
    });

    describe("when listing pods with descriptor with namespace=''", () => {
      let listRequest: Promise<Pod[] | null>;

      beforeEach(async () => {
        listRequest = api.list({
          namespace: "",
        });

        await flushPromises();
      });

      it("should request that the pods from all namespaces", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "GET",
          },
        ]);
      });

      describe("when the request resolves with empty data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/pods?limit=500",
              JSON.stringify({
                kind: "PodList",
                apiVersion: "v1",
                metadata: {},
                items: [],
              }),
            ),
          );
        });

        it("the call should resolve to an empty list", async () => {
          expect(await listRequest).toEqual([]);
        });
      });
    });

    describe("when listing pods with descriptor with namespace='default'", () => {
      let listRequest: Promise<Pod[] | null>;

      beforeEach(async () => {
        listRequest = api.list({
          namespace: "default",
        });

        await flushPromises();
      });

      it("should request that the pods from just the default namespace", () => {
        expect(fetchMock.mock.lastCall).toMatchObject([
          "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods?limit=500",
          {
            headers: {
              "content-type": "application/json",
            },
            method: "GET",
          },
        ]);
      });

      describe("when the request resolves with empty data", () => {
        beforeEach(async () => {
          await fetchMock.resolveSpecific(
            ["http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods?limit=500"],
            createMockResponseFromString(
              "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods?limit=500",
              JSON.stringify({
                kind: "PodList",
                apiVersion: "v1",
                metadata: {},
                items: [],
              }),
            ),
          );
        });

        it("the call should resolve to an empty list", async () => {
          expect(await listRequest).toEqual([]);
        });
      });
    });
  });

  describe("listing in pages", () => {
    const podsUrl = "http://127.0.0.1:9999/api-kube/api/v1/pods";
    let api: PodApi;

    const podListPage = (names: string[], metadata: { resourceVersion?: string; continue?: string } = {}) =>
      createMockResponseFromString(
        podsUrl,
        JSON.stringify({
          kind: "PodList",
          apiVersion: "v1",
          metadata: { resourceVersion: "42", ...metadata },
          items: names.map((name) => ({
            metadata: {
              name,
              namespace: "default",
              uid: `uid-${name}`,
              resourceVersion: "1",
              selfLink: `/api/v1/namespaces/default/pods/${name}`,
            },
          })),
        }),
      );

    const goneResponse = () =>
      createMockResponseFromString(
        podsUrl,
        JSON.stringify({
          kind: "Status",
          apiVersion: "v1",
          metadata: {},
          status: "Failure",
          message: "The provided continue parameter is too old to display a consistent list result.",
          reason: "Expired",
          code: 410,
        }),
        410,
      );

    const errorResponse = () =>
      createMockResponseFromString(
        podsUrl,
        JSON.stringify({
          kind: "Status",
          apiVersion: "v1",
          metadata: {},
          status: "Failure",
          message: "etcdserver: request timed out",
          reason: "InternalError",
          code: 500,
        }),
        500,
      );

    const requestedUrls = () => fetchMock.mock.calls.map(([url]) => url);
    const names = (pods: Pod[] | null) => pods?.map((pod) => pod.getName());

    // Resolves the oldest pending request, and lets the loop send the next one.
    const respond = async (response: ReturnType<typeof createMockResponseFromString>) => {
      await fetchMock.resolve(response);
      await flushPromises();
    };

    beforeEach(() => {
      api = new PodApi({
        logDebug: logger.debug,
        logError: logger.error,
        logInfo: logger.info,
        logWarn: logger.error,
        maybeKubeApi: kubeJsonApi,
      });
    });

    it("requests pages with limit and continue, and resolves with the items of every page in order", async () => {
      const listRequest = api.list();
      await flushPromises();

      await respond(podListPage(["a", "b"], { continue: "token-1" }));
      await respond(podListPage(["c", "d"], { continue: "token-2" }));
      await respond(podListPage(["e"]));

      expect(names(await listRequest)).toEqual(["a", "b", "c", "d", "e"]);
      expect(requestedUrls()).toEqual([
        `${podsUrl}?limit=500`,
        `${podsUrl}?limit=500&continue=token-1`,
        `${podsUrl}?limit=500&continue=token-2`,
      ]);
    });

    it("keeps the query of the caller on every page, and leaves its resourceVersion out of the continued ones", async () => {
      const listRequest = api.list({ namespace: "default" }, { labelSelector: "app=web", resourceVersion: "0" });
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));
      await respond(podListPage(["b"]));

      expect(names(await listRequest)).toEqual(["a", "b"]);
      expect(requestedUrls()).toEqual([
        "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods?labelSelector=app%3Dweb&resourceVersion=0&limit=500",
        "http://127.0.0.1:9999/api-kube/api/v1/namespaces/default/pods?labelSelector=app%3Dweb&limit=500&continue=token-1",
      ]);
    });

    it("makes one request when the response has no continue, as from an API that ignores limit", async () => {
      const listRequest = api.list();
      await flushPromises();

      await respond(podListPage(["a", "b", "c"]));

      expect(names(await listRequest)).toEqual(["a", "b", "c"]);
      expect(requestedUrls()).toEqual([`${podsUrl}?limit=500`]);
    });

    it("ends the list at an empty continue token", async () => {
      const listRequest = api.list();
      await flushPromises();

      await respond(podListPage(["a"], { continue: "" }));

      expect(names(await listRequest)).toEqual(["a"]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("makes one request with the limit of a caller that sets its own, even when the response has a continue", async () => {
      const listRequest = api.list({}, { limit: 1000 });
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));

      expect(names(await listRequest)).toEqual(["a"]);
      expect(requestedUrls()).toEqual([`${podsUrl}?limit=1000`]);
    });

    it("makes one request for refreshResourceVersion, with its limit of 1", async () => {
      const refresh = api.refreshResourceVersion();
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1", resourceVersion: "7" }));
      await refresh;

      expect(requestedUrls()).toEqual([`${podsUrl}?limit=1`]);
      expect(api.getResourceVersion()).toBe("7");
    });

    it("records the resource version of the list once it is complete, and the watch starts from it", async () => {
      const listRequest = api.list();
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));
      expect(api.getResourceVersion()).toBeUndefined();

      await respond(podListPage(["b"]));
      await listRequest;

      expect(api.getResourceVersion()).toBe("42");
      expect(api.getWatchUrl("")).toBe("/api/v1/pods?watch=1&resourceVersion=42");
    });

    it("starts the list again when a continue token has expired", async () => {
      const listRequest = api.list();
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1", resourceVersion: "42" }));
      await respond(goneResponse());
      await respond(podListPage(["a2"], { continue: "token-2", resourceVersion: "50" }));
      await respond(podListPage(["b2"], { resourceVersion: "50" }));

      expect(names(await listRequest)).toEqual(["a2", "b2"]);
      expect(requestedUrls()).toEqual([
        `${podsUrl}?limit=500`,
        `${podsUrl}?limit=500&continue=token-1`,
        `${podsUrl}?limit=500`,
        `${podsUrl}?limit=500&continue=token-2`,
      ]);
      expect(api.getResourceVersion()).toBe("50");
    });

    it("rejects when a continue token expires a second time", async () => {
      const listRequest = api.list();
      const rejection = expect(listRequest).rejects.toMatchObject({ code: 410 });
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));
      await respond(goneResponse());
      await respond(podListPage(["a"], { continue: "token-2" }));
      await respond(goneResponse());

      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(api.getResourceVersion()).toBeUndefined();
    });

    it("does not start again on a 410 of the first page, which has no continue token", async () => {
      const listRequest = api.list();
      const rejection = expect(listRequest).rejects.toMatchObject({ code: 410 });
      await flushPromises();

      await respond(goneResponse());

      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("rejects when a later page fails, and records no resource version", async () => {
      const listRequest = api.list();
      const rejection = expect(listRequest).rejects.toMatchObject({ code: 500 });
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));
      await respond(errorResponse());

      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(api.getResourceVersion()).toBeUndefined();
    });

    it("rejects when a later page is not a list", async () => {
      const listRequest = api.list();
      const rejection = expect(listRequest).rejects.toThrow(
        "GET multiple request to /api/v1/pods returned page 2 that is not a list",
      );
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));
      await respond(createMockResponseFromString(podsUrl, JSON.stringify({ metadata: {} })));

      await rejection;
    });

    it("passes the same request options, abort signal included, to every page", async () => {
      const controller = new AbortController();
      const listRequest = api.list({ reqInit: { signal: controller.signal } });
      await flushPromises();

      await respond(podListPage(["a"], { continue: "token-1" }));
      await respond(podListPage(["b"]));
      await listRequest;

      expect(fetchMock.mock.calls.map(([, init]) => init?.signal)).toEqual([controller.signal, controller.signal]);
    });

    it("stops between pages when the load is aborted", async () => {
      const controller = new AbortController();
      const listRequest = api.list({ reqInit: { signal: controller.signal } });
      const rejection = expect(listRequest).rejects.toMatchObject({ name: "AbortError" });
      await flushPromises();

      controller.abort();
      await respond(podListPage(["a"], { continue: "token-1" }));

      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(api.getResourceVersion()).toBeUndefined();
    });
  });
});
