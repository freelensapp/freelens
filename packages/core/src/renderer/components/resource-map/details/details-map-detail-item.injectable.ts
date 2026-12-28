/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import currentKubeObjectInDetailsInjectable from "../../kube-object-details/current-kube-object-in-details.injectable";
import { kubeObjectDetailItemInjectionToken } from "../../kube-object-details/kube-object-detail-items/kube-object-detail-item-injection-token";
import { DetailsMap } from "./details-map";
import { detailsMapKindsOf } from "./details-map-kinds";

const detailsMapDetailItemInjectable = getInjectable({
  id: "details-map-detail-item",

  instantiate: (di) => {
    const kubeObject = di.inject(currentKubeObjectInDetailsInjectable);

    return {
      Component: DetailsMap,
      enabled: computed(() => {
        const object = kubeObject.value.get()?.object;

        return Boolean(object && detailsMapKindsOf(object));
      }),
      // After the details of the object, and before its events.
      orderNumber: 20,
    };
  },

  injectionToken: kubeObjectDetailItemInjectionToken,
});

export default detailsMapDetailItemInjectable;
