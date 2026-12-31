/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { apiPrefix } from "../../../common/vars";
import { isClientGone } from "../../../main/freelens-proxy/abort-when-client-closes";
import { clusterRoute } from "../../../main/router/route";
import { getRouteInjectable } from "../../../main/router/router.injectable";
import { objectNamesPath } from "../common/object-names";
import objectNamesStreamsInjectable from "./object-names-streams.injectable";

/** Both kinds of response have these, but the types of the two do not agree on them. */
interface StreamedResponse {
  once(event: "close", listener: () => void): unknown;
  write(chunk: string): boolean;
  flushHeaders(): void;
}

const openObjectNamesRouteInjectable = getRouteInjectable({
  id: "open-object-names-route",

  instantiate: (di) => {
    const streams = di.inject(objectNamesStreamsInjectable);

    return clusterRoute({
      method: "get",
      path: `${apiPrefix}${objectNamesPath}/{id}`,
    })(({ cluster, params, raw: { res } }) => {
      const response = res as unknown as StreamedResponse;
      const controller = new AbortController();

      response.once("close", () => controller.abort());

      if (isClientGone(res)) controller.abort();

      streams.open(cluster, params.id, controller.signal, (message) => {
        if (!isClientGone(res)) response.write(`${JSON.stringify(message)}\n`);
      });

      res.setHeader("Content-Type", "application/x-ndjson");
      // The client sends the lists once it sees that the stream is open.
      response.flushHeaders();

      return { isAnswered: true };
    });
  },
});

export default openObjectNamesRouteInjectable;
