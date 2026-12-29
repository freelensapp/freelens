/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { getInjectable } from "@ogre-tools/injectable";
import { when } from "mobx";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import podStoreInjectable from "./store.injectable";

const loadPodsFromAllNamespacesInjectable = getInjectable({
  id: "load-pods-from-all-namespaces",
  instantiate: (di) => {
    const podStore = di.inject(podStoreInjectable);
    const context = di.inject(clusterFrameContextForNamespacedResourcesInjectable);
    const showErrorNotification = di.inject(showErrorNotificationInjectable);

    return async () => {
      // A subscription of the pod store with no namespaces of its own already
      // lists every selected namespace, and follows that selection. When every
      // namespace is selected, that list is the whole cluster, so listing it
      // again here would page through the same pods a second time. It is only
      // needed when that list failed, which the subscription does not report,
      // or when the selection changed before it was complete.
      if (context.hasSelectedAll) {
        await when(() => !podStore.isLoading);

        if (context.hasSelectedAll && podStore.loadErrors.length === 0) {
          return;
        }
      }

      await podStore.loadAll({
        namespaces: context.allNamespaces,
        onLoadFailure: (error) => showErrorNotification(`Can not load Pods. ${String(error)}`),
      });
    };
  },
});

export default loadPodsFromAllNamespacesInjectable;
