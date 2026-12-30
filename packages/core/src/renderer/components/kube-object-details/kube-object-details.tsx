/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./kube-object-details.scss";

import { Icon } from "@freelensapp/icon";
import { Spinner } from "@freelensapp/spinner";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { Drawer } from "../drawer";
import { Notice } from "../extensions/notice";
import hideDetailsInjectable from "../kube-detail-params/hide-details.injectable";
import kubeDetailsStackInjectable from "../kube-detail-params/kube-details-stack.injectable";
import kubeDetailsUrlParamInjectable from "../kube-detail-params/kube-details-url.injectable";
import { KubeObjectMenu } from "../kube-object-menu";
import currentKubeObjectInDetailsInjectable from "./current-kube-object-in-details.injectable";
import kubeObjectDetailItemsInjectable from "./kube-object-detail-items/kube-object-detail-items.injectable";

import type { KubeObject } from "@freelensapp/kube-object";

import type { IComputedValue } from "mobx";

import type { IAsyncComputed } from "../../../common/utils/async-computed";
import type { PageParam } from "../../navigation/page-param";
import type { HideDetails } from "../kube-detail-params/hide-details.injectable";
import type { KubeDetailsStack } from "../kube-detail-params/kube-details-stack.injectable";
import type { CurrentKubeObject } from "./current-kube-object-in-details.injectable";

export interface KubeObjectDetailsProps<Kube extends KubeObject = KubeObject> {
  className?: string;
  object: Kube;
}

interface Dependencies {
  detailComponents: IComputedValue<React.ElementType[]>;
  kubeObject: IAsyncComputed<CurrentKubeObject>;
  hideDetails: HideDetails;
  kubeDetailsUrlParam: PageParam<string>;
  kubeDetailsStack: KubeDetailsStack;
}

const NonInjectedKubeObjectDetails = observer((props: Dependencies) => {
  const { detailComponents, hideDetails, kubeObject, kubeDetailsUrlParam, kubeDetailsStack } = props;

  const currentKubeObject = kubeObject.value.get();
  const isLoading = kubeObject.pending.get();

  // Only open the drawer when an object is actually selected in the URL. The
  // async-computed reports `pending === true` on its very first evaluation even
  // when no object is selected; React 18's createRoot commits that transient
  // state, which flashed an empty details drawer open on startup (React 17's
  // legacy renderer never painted it). Gating on the URL param avoids the flash.
  const hasSelectedObject = Boolean(kubeDetailsUrlParam.get());
  const canGoBack = kubeDetailsStack.entries.get().length > 0;

  return (
    <Drawer
      className="KubeObjectDetails flex flex-col"
      open={hasSelectedObject && Boolean(isLoading || currentKubeObject)}
      title={currentKubeObject?.object ? `${currentKubeObject.object.kind}: ${currentKubeObject.object.getName()}` : ""}
      toolbar={
        <>
          {
            // A deleted object has nothing left to edit, delete, attach to or open the logs of.
            currentKubeObject?.object && !currentKubeObject.deleted && (
              <KubeObjectMenu object={currentKubeObject.object} toolbar={true} />
            )
          }
          {
            // At the end of the toolbar, just left of the close icon of the drawer.
            canGoBack && (
              <Icon
                material="arrow_back"
                tooltip="Back"
                onClick={kubeDetailsStack.back}
                data-testid="kube-object-details-back"
              />
            )
          }
        </>
      }
      onClose={hideDetails}
      testIdForClose="kube-object-details-close"
    >
      {isLoading && <Spinner center />}
      {currentKubeObject?.error && (
        <div className="m-auto">
          Resource loading has failed:
          <b>{currentKubeObject.error}</b>
        </div>
      )}
      {currentKubeObject?.object && (
        // A link of the details that opens other details opens them from within the drawer, as
        // `showDetails(selfLink, false)` does, so that the back icon leads back here.
        <div className="contents" onClickCapture={kubeDetailsStack.noteClickInDrawer}>
          {currentKubeObject.deleted && (
            <Notice className="mb-4">
              <span data-testid="kube-object-details-deleted-notice">
                This resource has been deleted. The details show its last known state.
              </span>
            </Notice>
          )}
          {detailComponents.get().map((Component, index) => (
            // The object id is part of the key so that switching to another
            // object remounts the detail components: otherwise React keeps the
            // same instances and every local state of the details (revealed
            // secrets, loaded references, expanded sections) leaks from one
            // object to the next (#2416).
            <Component key={`${currentKubeObject.object.getId()}-${index}`} object={currentKubeObject.object} />
          ))}
        </div>
      )}
    </Drawer>
  );
});

export const KubeObjectDetails = withInjectables<Dependencies>(NonInjectedKubeObjectDetails, {
  getProps: (di, props) => ({
    ...props,
    hideDetails: di.inject(hideDetailsInjectable),
    detailComponents: di.inject(kubeObjectDetailItemsInjectable),
    kubeObject: di.inject(currentKubeObjectInDetailsInjectable),
    kubeDetailsUrlParam: di.inject(kubeDetailsUrlParamInjectable),
    kubeDetailsStack: di.inject(kubeDetailsStackInjectable),
  }),
});
