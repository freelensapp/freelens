/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observableHistoryInjectionToken } from "@freelensapp/routing";
import { beforeEach, describe, expect, it } from "vitest";
import frameClusterIdInjectable from "../../../features/navigation/scoped-history/renderer/frame-cluster-id.injectable";
import scopedHistoryInjectable from "../../../features/navigation/scoped-history/renderer/scoped-history.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import kubeDetailsStackInjectable from "./kube-details-stack.injectable";
import kubeDetailsUrlParamInjectable from "./kube-details-url.injectable";
import showDetailsInjectable from "./show-details.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

const pod = "/api/v1/namespaces/default/pods/some-pod";
const event = "/api/v1/namespaces/default/events/some-event";
const deployment = "/apis/apps/v1/namespaces/default/deployments/some-deployment";
const otherPod = "/api/v1/namespaces/default/pods/other-pod";

// Each cluster has its own frame, and so its own injection container.
const getClusterFrame = (di: DiContainer) => {
  di.override(frameClusterIdInjectable, () => "some-cluster");

  return {
    showDetails: di.inject(showDetailsInjectable),
    stack: di.inject(kubeDetailsStackInjectable),
    details: di.inject(kubeDetailsUrlParamInjectable),
    history: di.inject(observableHistoryInjectionToken),
    scopedHistory: di.inject(scopedHistoryInjectable),
  };
};

describe("the stack of the details drawer", () => {
  describe("given two clusters", () => {
    let first: ReturnType<typeof getClusterFrame>;
    let second: ReturnType<typeof getClusterFrame>;

    beforeEach(() => {
      first = getClusterFrame(getDiForUnitTesting());
      second = getClusterFrame(getDiForUnitTesting());

      first.history.push("/pods");
      second.history.push("/deployments");

      first.showDetails(pod);
      first.showDetails(event, false);

      second.showDetails(deployment);
      second.showDetails(otherPod, false);
      second.showDetails(event, false);
    });

    it("keeps a stack for each cluster", () => {
      expect(first.stack.entries.get()).toEqual([pod]);
      expect(second.stack.entries.get()).toEqual([deployment, otherPod]);
    });

    it("goes back in one cluster without touching the other", () => {
      second.stack.back();

      expect(second.details.get()).toBe(otherPod);
      expect(second.stack.entries.get()).toEqual([deployment]);
      expect(first.details.get()).toBe(event);
      expect(first.stack.entries.get()).toEqual([pod]);

      first.stack.back();

      expect(first.details.get()).toBe(pod);
      expect(first.stack.entries.get()).toEqual([]);
      expect(second.stack.entries.get()).toEqual([deployment]);
    });

    it("goes back as the history of the cluster does, so that forward returns to the details left", () => {
      second.stack.back();

      expect(second.scopedHistory.peek("forward")).toBe(
        `/deployments?${new URLSearchParams({ "kube-details": event, "kube-selected": deployment })}`,
      );

      second.scopedHistory.go("forward");

      expect(second.details.get()).toBe(event);
      expect(second.stack.entries.get()).toEqual([]);
    });

    it("goes back to the details alone when the page changed in between", () => {
      first.history.push(`/events?${new URLSearchParams({ "kube-details": event })}`);
      first.stack.back();

      expect(first.history.location.pathname).toBe("/events");
      expect(first.details.get()).toBe(pod);
      expect(first.stack.entries.get()).toEqual([]);
    });

    it("closing the drawer of one cluster keeps the stack of the other", () => {
      first.showDetails("");

      expect(first.stack.entries.get()).toEqual([]);
      expect(second.stack.entries.get()).toEqual([deployment, otherPod]);
    });
  });

  describe("given details opened from a list", () => {
    let frame: ReturnType<typeof getClusterFrame>;

    beforeEach(() => {
      frame = getClusterFrame(getDiForUnitTesting());
      frame.history.push("/pods");
      frame.showDetails(pod);
    });

    it("is empty", () => {
      expect(frame.stack.entries.get()).toEqual([]);
    });

    it("does not push the same details opened again from inside the drawer", () => {
      frame.showDetails(pod, false);

      expect(frame.stack.entries.get()).toEqual([]);
    });

    it("does nothing on going back", () => {
      frame.stack.back();

      expect(frame.details.get()).toBe(pod);
    });

    it("starts anew when details are opened from inside the closed drawer", () => {
      frame.showDetails(event, false);
      frame.showDetails("");
      frame.showDetails(otherPod, false);

      expect(frame.stack.entries.get()).toEqual([]);
    });
  });
});
