/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observableHistoryInjectionToken } from "@freelensapp/routing";
import { getInjectable } from "@ogre-tools/injectable";
import { action, computed, observable, reaction } from "mobx";
import getDetailsUrlInjectable from "./get-details-url.injectable";
import kubeDetailsUrlParamInjectable from "./kube-details-url.injectable";

import type { IComputedValue } from "mobx";

/**
 * The details opened from within the details drawer, so that the drawer can go back to them.
 *
 * It lives in the injection container of the cluster frame, so every cluster keeps its own.
 */
export interface KubeDetailsStack {
  /**
   * The paths of the details to go back to, the last one first to go back to. Empty when the
   * details shown were opened from a list, or when the drawer is closed.
   */
  readonly entries: IComputedValue<readonly string[]>;
  /**
   * Records that the details of `selfLink` are about to be opened, from within the drawer when
   * `fromDrawer` is set: the details shown so far are pushed. Otherwise the stack starts anew.
   */
  open(selfLink: string, fromDrawer: boolean): void;
  /**
   * Shows the previous details and pops them from the stack. Does nothing when the stack is empty.
   */
  back(): void;
}

const kubeDetailsStackInjectable = getInjectable({
  id: "kube-details-stack",
  instantiate: (di): KubeDetailsStack => {
    const observableHistory = di.inject(observableHistoryInjectionToken);
    const kubeDetailsUrlParam = di.inject(kubeDetailsUrlParamInjectable);
    const getDetailsUrl = di.inject(getDetailsUrlInjectable);

    const getShownDetails = () => kubeDetailsUrlParam.get() ?? "";

    const entries = observable.array<string>([], { deep: false });
    // The details the stack leads to. When `kube-details` names others, it was changed other than
    // through the drawer, and the stack has to follow it.
    let leadsTo = getShownDetails();

    const follow = action((shown: string) => {
      if (shown === leadsTo) {
        return;
      }

      // Going to details that are on the stack, as the history buttons do, keeps what leads to
      // them. Anything else leaves nothing the user came from.
      const index = entries.lastIndexOf(shown);

      entries.replace(index >= 0 ? entries.slice(0, index) : []);
      leadsTo = shown;
    });

    // The container lives as long as the cluster frame, so the reaction is never disposed.
    reaction(getShownDetails, follow);

    return {
      entries: computed(() => entries.slice()),

      open: action((selfLink, fromDrawer) => {
        const shown = getShownDetails();

        follow(shown);

        if (!fromDrawer || !shown || !selfLink) {
          entries.clear();
        } else if (shown !== selfLink) {
          entries.push(shown);
        }

        leadsTo = selfLink;
      }),

      back: action(() => {
        const previous = entries.pop();

        if (previous === undefined) {
          return;
        }

        leadsTo = previous;
        observableHistory.merge({
          search: getDetailsUrl(previous, false),
        });
      }),
    };
  },
});

export default kubeDetailsStackInjectable;
