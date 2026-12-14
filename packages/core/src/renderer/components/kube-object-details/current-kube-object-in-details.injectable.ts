/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { getInjectable } from "@ogre-tools/injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import { asyncComputed } from "../../../common/utils/async-computed";
import kubeDetailsUrlParamInjectable from "../kube-detail-params/kube-details-url.injectable";

import type { KubeObject } from "@freelensapp/kube-object";

/**
 * The object whose details are open. `deleted` marks an object that is gone from the cluster: the
 * details show it as it was last seen, and nothing can be done with it any more.
 */
export type CurrentKubeObject =
  | undefined
  | { object: KubeObject; deleted?: boolean; error?: undefined }
  | { object?: undefined; deleted?: undefined; error: string };

const isNotFound = (error: unknown) => error instanceof JsonApiErrorParsed && error.code === 404;

const currentKubeObjectInDetailsInjectable = getInjectable({
  id: "current-kube-object-in-details",

  instantiate: (di) => {
    const urlParam = di.inject(kubeDetailsUrlParamInjectable);
    const apiManager = di.inject(apiManagerInjectable);

    // The last object shown for the path of the details, kept to show it after it is deleted.
    let lastSeen: { path: string; object: KubeObject } | undefined;
    // Only the latest evaluation may change `lastSeen`: an obsolete one that settles late must not
    // bring back the object of a path the details have left.
    let latestEvaluation = 0;

    return asyncComputed({
      betweenUpdates: "show-latest-value",

      async getValueFromObservedPromise(): Promise<CurrentKubeObject> {
        const evaluation = ++latestEvaluation;
        const path = urlParam.get();
        const store = apiManager.getStore(path);

        if (lastSeen?.path !== path) {
          lastSeen = undefined;
        }

        if (!store) {
          return undefined;
        }

        try {
          const object = store.getByPath(path) ?? (await store.loadFromPath(path));

          if (evaluation === latestEvaluation) {
            lastSeen = { path, object };
          }

          return { object };
        } catch (error) {
          if (isNotFound(error) && lastSeen?.path === path) {
            return { object: lastSeen.object, deleted: true };
          }

          return { error: String(error) };
        }
      },
    });
  },
});

export default currentKubeObjectInDetailsInjectable;
