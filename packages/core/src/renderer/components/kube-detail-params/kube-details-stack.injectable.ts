/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observableHistoryInjectionToken, parsePath } from "@freelensapp/routing";
import { getInjectable } from "@ogre-tools/injectable";
import { action, computed, observable, reaction } from "mobx";
import scopedHistoryInjectable from "../../../features/navigation/scoped-history/renderer/scoped-history.injectable";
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
   * Records that the details of `selfLink` are about to be opened: from within the drawer when
   * `fromDrawer` is set, which pushes the details shown so far, and from a list otherwise, which
   * starts the stack anew.
   */
  open(selfLink: string, fromDrawer: boolean): void;
  /**
   * Records a click inside the content of the drawer, so that details a link of the content opens
   * count as opened from within the drawer. Called in the capture phase, before the link handles
   * the click.
   */
  noteClickInDrawer(): void;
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
    // through `open` or `back`, and the stack has to follow it.
    let leadsTo = getShownDetails();
    // Set while a click inside the content of the drawer is being handled.
    let clickInDrawer = false;

    const moveTo = (next: string, fromDrawer: boolean) => {
      if (next === leadsTo) {
        return;
      }

      // Details that are on the stack keep what leads to them, as going back would. Details opened
      // from within the drawer push those shown so far. Anything else leaves nothing the user came
      // from: the history buttons, a route change or a link outside the drawer went elsewhere.
      const index = entries.lastIndexOf(next);

      if (index >= 0) {
        entries.splice(index);
      } else if (fromDrawer && leadsTo && next) {
        entries.push(leadsTo);
      } else {
        entries.clear();
      }

      leadsTo = next;
    };

    // The container lives as long as the cluster frame, so the reaction is never disposed.
    reaction(
      getShownDetails,
      action((shown: string) => moveTo(shown, clickInDrawer)),
    );

    return {
      entries: computed(() => entries.slice()),

      open: action((selfLink, fromDrawer) => {
        moveTo(getShownDetails(), clickInDrawer);

        if (fromDrawer) {
          moveTo(selfLink, true);
        } else {
          entries.clear();
          leadsTo = selfLink;
        }
      }),

      noteClickInDrawer: () => {
        clickInDrawer = true;
        // A link navigates synchronously, while its click is handled. A macrotask rather than a
        // microtask, which would run between the capture and the bubble listeners of the click.
        setTimeout(() => {
          clickInDrawer = false;
        });
      },

      back: action(() => {
        const previous = entries.pop();

        if (previous === undefined) {
          return;
        }

        leadsTo = previous;

        // When the step back of the history of the cluster leads to these details, the back icon
        // takes that step, as the back button of the top bar would, so that forward returns to the
        // details left. It does not when the history went elsewhere in between. The scoped history
        // is injected here, not with the stack, so that `showDetails` and the details lists do not need
        // the cluster frame. The cluster frame creates it when it starts, so it has the whole history.
        const scopedHistory = di.inject(scopedHistoryInjectable);
        const stepBack = scopedHistory.peek("back");
        const { pathname, search } = stepBack === undefined ? {} : parsePath(stepBack);

        if (
          pathname === observableHistory.location.pathname &&
          new URLSearchParams(search).get(kubeDetailsUrlParam.name) === previous
        ) {
          scopedHistory.go("back");
        } else {
          observableHistory.merge({
            search: getDetailsUrl(previous, false),
          });
        }
      }),
    };
  },
});

export default kubeDetailsStackInjectable;
