/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { KubeObject } from "@freelensapp/kube-object";
import { act } from "@testing-library/react";
import { observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import hideDetailsInjectable from "../../../renderer/components/kube-detail-params/hide-details.injectable";
import showDetailsInjectable from "../../../renderer/components/kube-detail-params/show-details.injectable";
import currentKubeObjectInDetailsInjectable from "../../../renderer/components/kube-object-details/current-kube-object-in-details.injectable";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";

import type { KubeApi } from "@freelensapp/kube-api";

import type { RenderResult } from "@testing-library/react";

import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { IAsyncComputed } from "../../../common/utils/async-computed";
import type { CurrentKubeObject } from "../../../renderer/components/kube-object-details/current-kube-object-in-details.injectable";
import type { ApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import type { FakeExtensionOptions } from "../../../renderer/components/test-utils/get-extension-fake";

const pathOf = (name: string) => `/api/some-api-version/namespaces/some-namespace/some-kind/${name}`;

const getKubeObjectStub = (name: string, uid: string, phase = "Running") =>
  KubeObject.create({
    apiVersion: "some-api-version",
    kind: "some-kind",
    metadata: {
      uid,
      name,
      resourceVersion: "some-resource-version",
      namespace: "some-namespace",
      selfLink: pathOf(name),
    },
    status: { phase },
  });

const notFound = (name: string) =>
  new JsonApiErrorParsed({ code: 404, message: `some-kind "${name}" not found` }, [`some-kind "${name}" not found`]);

const forbidden = (name: string) =>
  new JsonApiErrorParsed({ code: 403, message: `some-kind "${name}" is forbidden` }, [
    `some-kind "${name}" is forbidden`,
  ]);

const Details = ({ object }: { object: KubeObject }) => (
  <div data-testid="details">
    <span data-testid="details-uid">{object.getId()}</span>
    <span data-testid="details-phase">{(object as KubeObject & { status: { phase: string } }).status.phase}</span>
  </div>
);

describe("details of a kube object that is deleted", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;
  let itemsByPath: Map<string, KubeObject>;
  let loadFromPath: ReturnType<typeof vi.fn<(path: string) => Promise<KubeObject>>>;
  let current: IAsyncComputed<CurrentKubeObject>;
  let subscribeObject: ReturnType<typeof vi.fn>;
  let unsubscribeObject: ReturnType<typeof vi.fn>;
  let showDetails: (path: string) => void;
  let hideDetails: () => void;

  const setItem = async (path: string, object: KubeObject) => {
    await act(async () => {
      runInAction(() => itemsByPath.set(path, object));
    });
  };

  const removeItem = async (path: string) => {
    await act(async () => {
      runInAction(() => itemsByPath.delete(path));
    });
  };

  const open = async (path: string) => {
    await act(async () => {
      showDetails(path);
    });
  };

  beforeEach(async () => {
    builder = getApplicationBuilder();
    builder.setEnvironmentToClusterFrame();

    itemsByPath = observable.map<string, KubeObject>({}, { deep: false });
    loadFromPath = vi.fn<(path: string) => Promise<KubeObject>>();
    unsubscribeObject = vi.fn();
    subscribeObject = vi.fn(() => unsubscribeObject);

    builder.afterWindowStart(({ windowDi }) => {
      const apiManager = windowDi.inject(apiManagerInjectable);
      const api = {
        apiBase: "/api/some-api-version/some-kind",
      } as Partial<KubeApi<KubeObject>> as KubeApi<KubeObject>;
      const store = {
        api,
        loadFromPath,
        subscribeObject,
        getByPath: (path: string) => itemsByPath.get(path),
      } as Partial<KubeObjectStore<KubeObject>> as KubeObjectStore<KubeObject>;

      apiManager.registerApi(api);
      apiManager.registerStore(store);
    });

    const testExtension: FakeExtensionOptions = {
      id: "test-extension-id",
      name: "test-extension",
      rendererOptions: {
        kubeObjectDetailItems: [
          {
            kind: "some-kind",
            apiVersions: ["some-api-version"],
            components: { Details },
          },
        ],
      },
    };

    rendered = await builder.render();
    builder.extensions.enable(testExtension);

    const windowDi = builder.applicationWindow.only.di;

    current = windowDi.inject(currentKubeObjectInDetailsInjectable);
    showDetails = windowDi.inject(showDetailsInjectable);
    hideDetails = windowDi.inject(hideDetailsInjectable);
  });

  describe("given the details of an object in the store are open", () => {
    beforeEach(async () => {
      await setItem(pathOf("some-pod"), getKubeObjectStub("some-pod", "uid-1", "Running"));
      await open(pathOf("some-pod"));
    });

    it("shows the object, not marked as deleted", () => {
      expect(current.value.get()).toEqual({ object: expect.any(KubeObject) });
      expect(current.value.get()?.deleted).toBeFalsy();
    });

    it("subscribes to the object while its details are open", () => {
      expect(subscribeObject).toHaveBeenCalledExactlyOnceWith({
        name: "some-pod",
        namespace: "some-namespace",
        resourceVersion: "some-resource-version",
      });
    });

    it("stops the subscription when the drawer closes", async () => {
      await act(async () => {
        hideDetails();
      });

      expect(unsubscribeObject).toHaveBeenCalledTimes(1);
    });

    it("shows the toolbar", () => {
      expect(rendered.getByTestId("menu-actions-for-kube-object-menu-for-uid-1")).toBeInTheDocument();
    });

    it("does not show the notice", () => {
      expect(rendered.queryByTestId("kube-object-details-deleted-notice")).not.toBeInTheDocument();
    });

    describe("when the object leaves the store and loading it gives a 404", () => {
      beforeEach(async () => {
        loadFromPath.mockRejectedValue(notFound("some-pod"));
        await removeItem(pathOf("some-pod"));
      });

      it("keeps the last object seen, marked as deleted", () => {
        const value = current.value.get();

        expect(value?.deleted).toBe(true);
        expect(value?.object?.getId()).toBe("uid-1");
        expect(value?.error).toBeUndefined();
      });

      it("keeps the details at their last state", () => {
        expect(rendered.getByTestId("details-uid")).toHaveTextContent("uid-1");
        expect(rendered.getByTestId("details-phase")).toHaveTextContent("Running");
      });

      it("hides the toolbar", () => {
        expect(rendered.queryByTestId("menu-actions-for-kube-object-menu-for-uid-1")).not.toBeInTheDocument();
      });

      it("shows the notice", () => {
        expect(rendered.getByTestId("kube-object-details-deleted-notice")).toHaveTextContent(
          "This resource has been deleted. The details show its last known state.",
        );
      });

      it("does not show the error", () => {
        expect(rendered.queryByText("Resource loading has failed:")).not.toBeInTheDocument();
      });

      describe("when an object with the same path appears again", () => {
        beforeEach(async () => {
          await setItem(pathOf("some-pod"), getKubeObjectStub("some-pod", "uid-2", "Pending"));
        });

        it("shows the new object, not marked as deleted", () => {
          const value = current.value.get();

          expect(value?.deleted).toBeFalsy();
          expect(value?.object?.getId()).toBe("uid-2");
        });

        it("shows the details of the new object", () => {
          expect(rendered.getByTestId("details-uid")).toHaveTextContent("uid-2");
          expect(rendered.getByTestId("details-phase")).toHaveTextContent("Pending");
        });

        it("shows the toolbar of the new object", () => {
          expect(rendered.getByTestId("menu-actions-for-kube-object-menu-for-uid-2")).toBeInTheDocument();
        });

        it("does not show the notice", () => {
          expect(rendered.queryByTestId("kube-object-details-deleted-notice")).not.toBeInTheDocument();
        });
      });

      describe("when the drawer is closed and the same path is opened again", () => {
        beforeEach(async () => {
          await act(async () => {
            hideDetails();
          });
          await open(pathOf("some-pod"));
        });

        it("forgets the object and shows the error", () => {
          expect(current.value.get()).toEqual({ error: 'some-kind "some-pod" not found' });
        });
      });

      describe("when another object is opened and then the same path again", () => {
        beforeEach(async () => {
          await setItem(pathOf("other-pod"), getKubeObjectStub("other-pod", "uid-3"));
          await open(pathOf("other-pod"));
          await open(pathOf("some-pod"));
        });

        it("forgets the object and shows the error", () => {
          expect(current.value.get()).toEqual({ error: 'some-kind "some-pod" not found' });
        });
      });
    });

    describe("when the object leaves the store but still loads, as when the namespace filter changes", () => {
      beforeEach(async () => {
        loadFromPath.mockResolvedValue(getKubeObjectStub("some-pod", "uid-1", "Succeeded"));
        await removeItem(pathOf("some-pod"));
      });

      it("shows the loaded object, not marked as deleted", () => {
        const value = current.value.get();

        expect(value?.deleted).toBeFalsy();
        expect(value?.object?.getId()).toBe("uid-1");
        expect(rendered.getByTestId("details-phase")).toHaveTextContent("Succeeded");
      });

      it("shows the toolbar", () => {
        expect(rendered.getByTestId("menu-actions-for-kube-object-menu-for-uid-1")).toBeInTheDocument();
      });
    });

    describe("when the object leaves the store and loading it gives another error", () => {
      beforeEach(async () => {
        loadFromPath.mockRejectedValue(forbidden("some-pod"));
        await removeItem(pathOf("some-pod"));
      });

      it("shows the error", () => {
        expect(current.value.get()).toEqual({ error: 'some-kind "some-pod" is forbidden' });
        expect(rendered.getByText('some-kind "some-pod" is forbidden')).toBeInTheDocument();
      });
    });
  });

  describe("when the details of a path never seen are opened and loading it gives a 404", () => {
    beforeEach(async () => {
      loadFromPath.mockRejectedValue(notFound("stale-pod"));
      await open(pathOf("stale-pod"));
    });

    it("shows the error", () => {
      expect(current.value.get()).toEqual({ error: 'some-kind "stale-pod" not found' });
      expect(rendered.getByText('some-kind "stale-pod" not found')).toBeInTheDocument();
    });

    it("does not show the notice", () => {
      expect(rendered.queryByTestId("kube-object-details-deleted-notice")).not.toBeInTheDocument();
    });
  });
});
