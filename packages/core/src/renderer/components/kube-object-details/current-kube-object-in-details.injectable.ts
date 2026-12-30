/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { parseKubeApi } from "@freelensapp/kube-api";
import { getInjectable } from "@ogre-tools/injectable";
import { compareStructural, reaction, untracked } from "mobx";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import { asyncComputed } from "../../../common/utils/async-computed";
import { getLoadErrorMessage } from "../../utils/get-load-error-message";
import kubeDetailsStackInjectable from "../kube-detail-params/kube-details-stack.injectable";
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
    const kubeDetailsStack = di.inject(kubeDetailsStackInjectable);

    // The last object shown for the path of the details, kept to show it after it is deleted, and
    // for every path the back icon of the drawer leads to, so that going back to an object deleted
    // in the meantime shows it as deleted too.
    const lastSeen = new Map<string, KubeObject>();
    // Only the latest evaluation may change `lastSeen`: an obsolete one that settles late must not
    // bring back the object of a path the details have left.
    let latestEvaluation = 0;

    // Details opened directly, such as through a reference of another object,
    // can otherwise hold the only object of the store: nothing has listed the
    // resource, so no watch of the list exists either. Watch the object itself
    // while its details are open. A watch that already lists the resource
    // duplicates little: the field selector keeps this one to the object.
    let unsubscribeObject: (() => void) | undefined;
    let subscribedPath: string | undefined;

    reaction(
      () => {
        const path = urlParam.get();
        const store = apiManager.getStore(path);

        return { path, hasObject: Boolean(path && store?.getByPath(path)) };
      },
      ({ path }) => {
        if (path !== subscribedPath) {
          unsubscribeObject?.();
          unsubscribeObject = undefined;
          subscribedPath = undefined;
        }

        if (!path || subscribedPath === path) {
          return;
        }

        const store = apiManager.getStore(path);
        const object = store?.getByPath(path);
        const parsed = parseKubeApi(path);

        if (!store || !object || !parsed?.name) {
          return;
        }

        subscribedPath = path;
        unsubscribeObject = store.subscribeObject({
          name: parsed.name,
          namespace: parsed.namespace,
          resourceVersion: object.metadata.resourceVersion,
        });
      },
      { fireImmediately: true, equals: compareStructural },
    );

    return asyncComputed({
      betweenUpdates: "show-latest-value",

      async getValueFromObservedPromise(): Promise<CurrentKubeObject> {
        const evaluation = ++latestEvaluation;
        const path = urlParam.get();
        const store = apiManager.getStore(path);

        // Read untracked: the stack changes before the path does, and must not evaluate it again.
        const kept = new Set([path, ...untracked(() => kubeDetailsStack.entries.get())]);

        for (const seenPath of lastSeen.keys()) {
          if (!kept.has(seenPath)) {
            lastSeen.delete(seenPath);
          }
        }

        if (!store) {
          return undefined;
        }

        try {
          const object = store.getByPath(path) ?? (await store.loadFromPath(path));

          if (evaluation === latestEvaluation) {
            lastSeen.set(path, object);
          }

          return { object };
        } catch (error) {
          const seen = lastSeen.get(path);

          if (isNotFound(error) && seen) {
            return { object: seen, deleted: true };
          }

          return { error: getLoadErrorMessage(error) };
        }
      },
    });
  },
});

export default currentKubeObjectInDetailsInjectable;
