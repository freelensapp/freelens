/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import Joi from "joi";
import { apiPrefix } from "../../../common/vars";
import { payloadValidatedClusterRoute } from "../../../main/router/route";
import { getRouteInjectable } from "../../../main/router/router.injectable";
import { nodeDrainTargetError } from "../common/node-drain";
import drainAnnotationInjectable from "./drain-annotation.injectable";
import nodeDrainsInjectable, { nodeDrainKey } from "./node-drains.injectable";

interface StopNodeDrainPayload {
  node: string;
}

const stopNodeDrainPayloadValidator = Joi.object<StopNodeDrainPayload>({
  node: Joi.string().required(),
}).custom((payload: StopNodeDrainPayload, helpers) => {
  const error = nodeDrainTargetError({ node: payload.node, requestedAt: 0 });

  return error ? helpers.message({ custom: error }) : payload;
});

const stopNodeDrainRouteInjectable = getRouteInjectable({
  id: "stop-node-drain-route",
  instantiate: (di) => {
    const nodeDrains = di.inject(nodeDrainsInjectable);
    const drainAnnotation = di.inject(drainAnnotationInjectable);

    return payloadValidatedClusterRoute({
      method: "post",
      path: `${apiPrefix}/nodes/drain/stop`,
      payloadValidator: stopNodeDrainPayloadValidator,
    })(async ({ cluster, payload }) => {
      const drain = nodeDrains.running.get(nodeDrainKey(cluster.id, payload.node));

      if (drain) {
        // Ctrl+C, as in a terminal: kubectl stops, its output stays in the tab, and its end removes
        // the mark.
        drain.write("\x03");
      } else {
        await drainAnnotation.unmark(cluster, payload.node);
      }

      return { response: {} };
    });
  },
});

export default stopNodeDrainRouteInjectable;
