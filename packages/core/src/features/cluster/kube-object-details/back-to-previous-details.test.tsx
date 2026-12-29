/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { KubeObject } from "@freelensapp/kube-object";
import { Link, observableHistoryInjectionToken } from "@freelensapp/routing";
import { act, fireEvent } from "@testing-library/react";
import { observable, runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import kubeDetailsUrlParamInjectable from "../../../renderer/components/kube-detail-params/kube-details-url.injectable";
import kubeSelectedUrlParamInjectable from "../../../renderer/components/kube-detail-params/kube-selected-url.injectable";
import showDetailsInjectable from "../../../renderer/components/kube-detail-params/show-details.injectable";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import { advanceFakeTime } from "../../../test-utils/use-fake-time";

import type { KubeApi } from "@freelensapp/kube-api";
import type { ObservableHistory } from "@freelensapp/routing";

import type { RenderResult } from "@testing-library/react";

import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { ShowDetails } from "../../../renderer/components/kube-detail-params/show-details.injectable";
import type { ApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import type { FakeExtensionOptions } from "../../../renderer/components/test-utils/get-extension-fake";
import type { PageParam } from "../../../renderer/navigation/page-param";

const pathOf = (name: string) => `/api/some-api-version/namespaces/some-namespace/some-kind/${name}`;

const getKubeObjectStub = (name: string) =>
  KubeObject.create({
    apiVersion: "some-api-version",
    kind: "some-kind",
    metadata: {
      uid: `uid-of-${name}`,
      name,
      resourceVersion: "some-resource-version",
      namespace: "some-namespace",
      selfLink: pathOf(name),
    },
  });

const notFound = (name: string) =>
  new JsonApiErrorParsed({ code: 404, message: `some-kind "${name}" not found` }, [`some-kind "${name}" not found`]);

const names = ["some-deployment", "some-pod", "some-event", "other-pod"];

// Details with a link to the details of every object, as the links of the real details to an
// owner, a node or an involved object.
const Details = ({ object }: { object: KubeObject }) => (
  <div>
    <div data-testid="details-name">{object.getName()}</div>
    {names.map((name) => (
      <Link key={name} data-testid={`link-to-${name}`} to={`?${new URLSearchParams({ "kube-details": pathOf(name) })}`}>
        {name}
      </Link>
    ))}
  </div>
);

describe("going back to the previous details from details opened inside the details drawer", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;
  let itemsByPath: Map<string, KubeObject>;
  let loadFromPath: ReturnType<typeof vi.fn<(path: string) => Promise<KubeObject>>>;
  let showDetails: ShowDetails;
  let observableHistory: ObservableHistory<unknown>;
  let kubeDetailsUrlParam: PageParam<string>;
  let kubeSelectedUrlParam: PageParam<string>;

  const openFromList = async (name: string) => {
    await act(async () => {
      showDetails(pathOf(name));
    });
  };

  const openFromDrawer = async (name: string) => {
    await act(async () => {
      showDetails(pathOf(name), false);
    });
  };

  const historyAct = async (callback: () => void) => {
    await act(async () => {
      callback();
    });
  };

  const queryBackIcon = () => rendered.queryByTestId("kube-object-details-back");

  const clickBack = async () => {
    await act(async () => {
      fireEvent.click(rendered.getByTestId("kube-object-details-back"));
    });
  };

  const clickLinkInDrawer = async (name: string) => {
    await act(async () => {
      fireEvent.click(rendered.getByTestId(`link-to-${name}`));
    });
    // The drawer forgets the click once it has been handled.
    await act(async () => {
      advanceFakeTime(0);
    });
  };

  const shownName = () => rendered.getByTestId("details-name").textContent;

  beforeEach(async () => {
    builder = getApplicationBuilder();
    builder.setEnvironmentToClusterFrame();

    itemsByPath = observable.map<string, KubeObject>(
      Object.fromEntries(names.map((name) => [pathOf(name), getKubeObjectStub(name)])),
      { deep: false },
    );
    loadFromPath = vi.fn<(path: string) => Promise<KubeObject>>();

    builder.afterWindowStart(({ windowDi }) => {
      const apiManager = windowDi.inject(apiManagerInjectable);
      const api = {
        apiBase: "/api/some-api-version/some-kind",
      } as Partial<KubeApi<KubeObject>> as KubeApi<KubeObject>;
      const store = {
        api,
        loadFromPath,
        subscribeObject: () => () => {},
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

    showDetails = windowDi.inject(showDetailsInjectable);
    observableHistory = windowDi.inject(observableHistoryInjectionToken);
    kubeDetailsUrlParam = windowDi.inject(kubeDetailsUrlParamInjectable);
    kubeSelectedUrlParam = windowDi.inject(kubeSelectedUrlParamInjectable);
  });

  describe("given details opened from a list", () => {
    beforeEach(async () => {
      await openFromList("some-pod");
    });

    it("shows the details", () => {
      expect(shownName()).toBe("some-pod");
    });

    it("does not show the back icon", () => {
      expect(queryBackIcon()).not.toBeInTheDocument();
    });

    describe("when details are opened from inside the drawer", () => {
      beforeEach(async () => {
        await openFromDrawer("some-event");
      });

      it("shows the new details", () => {
        expect(shownName()).toBe("some-event");
      });

      it("shows the back icon just left of the close icon", () => {
        const backIcon = rendered.getByTestId("kube-object-details-back");
        const iconsOfTheHeader = [...(backIcon.parentElement?.querySelectorAll(":scope > .Icon") ?? [])];

        expect(iconsOfTheHeader.slice(-2)).toEqual([backIcon, rendered.getByTestId("kube-object-details-close")]);
      });

      describe("when the back icon is clicked", () => {
        beforeEach(async () => {
          await clickBack();
        });

        it("shows the previous details", () => {
          expect(shownName()).toBe("some-pod");
        });

        it("does not show the back icon", () => {
          expect(queryBackIcon()).not.toBeInTheDocument();
        });

        it("keeps the object of the list selected", () => {
          expect(kubeSelectedUrlParam.get()).toBe(pathOf("some-pod"));
        });
      });

      describe("when the close icon is clicked", () => {
        beforeEach(async () => {
          await act(async () => {
            fireEvent.click(rendered.getByTestId("kube-object-details-close"));
          });
        });

        it("closes the drawer", () => {
          expect(kubeDetailsUrlParam.get()).toBeFalsy();
        });

        it("opens the next details from a list without the back icon", async () => {
          await openFromList("other-pod");

          expect(shownName()).toBe("other-pod");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });

        it("opens the next details from inside the drawer without going back to the closed ones", async () => {
          await openFromList("other-pod");
          await openFromDrawer("some-event");

          expect(queryBackIcon()).toBeInTheDocument();

          await clickBack();

          expect(shownName()).toBe("other-pod");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });
      });

      describe("when Escape is pressed", () => {
        beforeEach(async () => {
          await act(async () => {
            fireEvent.keyDown(window, { code: "Escape" });
          });
        });

        it("closes the drawer", () => {
          expect(kubeDetailsUrlParam.get()).toBeFalsy();
        });

        it("opens the next details from a list without the back icon", async () => {
          await openFromList("other-pod");

          expect(queryBackIcon()).not.toBeInTheDocument();
        });
      });

      describe("when other details are opened from a list", () => {
        beforeEach(async () => {
          await openFromList("other-pod");
        });

        it("starts a new stack, without the back icon", () => {
          expect(shownName()).toBe("other-pod");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });
      });

      describe("when the history goes back", () => {
        beforeEach(async () => {
          await historyAct(() => observableHistory.goBack());
        });

        it("shows the previous details, without the back icon", () => {
          expect(shownName()).toBe("some-pod");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });

        describe("when the history goes forward", () => {
          beforeEach(async () => {
            await historyAct(() => observableHistory.goForward());
          });

          it("shows the details again, without bringing back the dropped entry", () => {
            expect(shownName()).toBe("some-event");
            expect(queryBackIcon()).not.toBeInTheDocument();
          });
        });
      });

      describe("when the route changes", () => {
        beforeEach(async () => {
          await historyAct(() => observableHistory.push("/some-other-route"));
        });

        it("closes the drawer", () => {
          expect(kubeDetailsUrlParam.get()).toBeFalsy();
        });

        describe("when a link opens the same details again", () => {
          beforeEach(async () => {
            await historyAct(() =>
              observableHistory.merge({
                search: `?${new URLSearchParams({ "kube-details": pathOf("some-event") })}`,
              }),
            );
          });

          it("does not show the back icon to the details left before", () => {
            expect(shownName()).toBe("some-event");
            expect(queryBackIcon()).not.toBeInTheDocument();
          });
        });
      });

      describe("when a link opens details that are not on the stack", () => {
        beforeEach(async () => {
          await historyAct(() =>
            observableHistory.merge({
              search: `?${new URLSearchParams({ "kube-details": pathOf("other-pod") })}`,
            }),
          );
        });

        it("does not show the back icon", () => {
          expect(shownName()).toBe("other-pod");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });
      });

      describe("when the details shown so far are deleted and the back icon is clicked", () => {
        beforeEach(async () => {
          loadFromPath.mockRejectedValue(notFound("some-pod"));
          await act(async () => {
            runInAction(() => itemsByPath.delete(pathOf("some-pod")));
          });
          await clickBack();
        });

        it("shows the last known state of the deleted object", () => {
          expect(shownName()).toBe("some-pod");
          expect(rendered.getByTestId("kube-object-details-deleted-notice")).toBeInTheDocument();
        });

        it("does not show the error", () => {
          expect(rendered.queryByText("Resource loading has failed:")).not.toBeInTheDocument();
        });
      });

      describe("when the details shown are deleted", () => {
        beforeEach(async () => {
          loadFromPath.mockRejectedValue(notFound("some-event"));
          await act(async () => {
            runInAction(() => itemsByPath.delete(pathOf("some-event")));
          });
        });

        it("shows the deleted object with the back icon, but without the menu", () => {
          expect(rendered.getByTestId("kube-object-details-deleted-notice")).toBeInTheDocument();
          expect(queryBackIcon()).toBeInTheDocument();
          expect(
            rendered.queryByTestId("menu-actions-for-kube-object-menu-for-uid-of-some-event"),
          ).not.toBeInTheDocument();
        });

        it("goes back to the previous details", async () => {
          await clickBack();

          expect(shownName()).toBe("some-pod");
          expect(rendered.queryByTestId("kube-object-details-deleted-notice")).not.toBeInTheDocument();
        });
      });
    });
  });

  describe("given details opened from a list and a link inside the drawer clicked", () => {
    beforeEach(async () => {
      await openFromList("some-deployment");
      await clickLinkInDrawer("some-pod");
    });

    it("shows the details the link leads to, with the back icon", () => {
      expect(shownName()).toBe("some-pod");
      expect(queryBackIcon()).toBeInTheDocument();
    });

    describe("when another link inside the drawer is clicked", () => {
      beforeEach(async () => {
        await clickLinkInDrawer("some-event");
      });

      it("goes back through every level", async () => {
        expect(shownName()).toBe("some-event");

        await clickBack();

        expect(shownName()).toBe("some-pod");
        expect(queryBackIcon()).toBeInTheDocument();

        await clickBack();

        expect(shownName()).toBe("some-deployment");
        expect(queryBackIcon()).not.toBeInTheDocument();
      });

      describe("when a link inside the drawer leads to details on the stack", () => {
        beforeEach(async () => {
          await clickLinkInDrawer("some-deployment");
        });

        it("drops the entries above them, as going back would", () => {
          expect(shownName()).toBe("some-deployment");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });
      });

      describe("when a link outside the drawer opens other details", () => {
        beforeEach(async () => {
          await historyAct(() =>
            observableHistory.merge({
              search: `?${new URLSearchParams({ "kube-details": pathOf("other-pod") })}`,
            }),
          );
        });

        it("does not show the back icon", () => {
          expect(shownName()).toBe("other-pod");
          expect(queryBackIcon()).not.toBeInTheDocument();
        });
      });
    });
  });

  describe("given details opened from a list and two levels opened from inside the drawer", () => {
    beforeEach(async () => {
      await openFromList("some-deployment");
      await openFromDrawer("some-pod");
      await openFromDrawer("some-event");
    });

    it("shows the last details with the back icon", () => {
      expect(shownName()).toBe("some-event");
      expect(queryBackIcon()).toBeInTheDocument();
    });

    it("goes back through every level", async () => {
      await clickBack();

      expect(shownName()).toBe("some-pod");
      expect(queryBackIcon()).toBeInTheDocument();

      await clickBack();

      expect(shownName()).toBe("some-deployment");
      expect(queryBackIcon()).not.toBeInTheDocument();
    });

    it("keeps the object of the list selected on every level", async () => {
      expect(kubeSelectedUrlParam.get()).toBe(pathOf("some-deployment"));

      await clickBack();

      expect(kubeSelectedUrlParam.get()).toBe(pathOf("some-deployment"));
    });

    describe("when the history goes back one step", () => {
      beforeEach(async () => {
        await historyAct(() => observableHistory.goBack());
      });

      it("keeps only what leads to the details shown", async () => {
        expect(shownName()).toBe("some-pod");
        expect(queryBackIcon()).toBeInTheDocument();

        await clickBack();

        expect(shownName()).toBe("some-deployment");
        expect(queryBackIcon()).not.toBeInTheDocument();
      });
    });

    describe("when a link opens details that are on the stack", () => {
      beforeEach(async () => {
        await historyAct(() =>
          observableHistory.merge({
            search: `?${new URLSearchParams({ "kube-details": pathOf("some-deployment") })}`,
          }),
        );
      });

      it("drops the entries above them", () => {
        expect(shownName()).toBe("some-deployment");
        expect(queryBackIcon()).not.toBeInTheDocument();
      });
    });
  });
});
