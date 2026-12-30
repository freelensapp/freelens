/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { apiPrefix } from "../../../common/vars";
import { clusterRoute } from "../../../main/router/route";
import { getRouteInjectable } from "../../../main/router/router.injectable";
import { type NameList, objectNamesPath } from "../common/object-names";
import objectNamesStreamsInjectable from "./object-names-streams.injectable";

/** An extension can name any text as a namespace, which is a part of the path of a request here. */
const namespaceName = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

const isNameList = (value: unknown): value is NameList => {
  const { kind, namespace } = (value ?? {}) as Partial<Record<keyof NameList, unknown>>;

  return (kind === "ConfigMap" || kind === "Secret") && typeof namespace === "string" && namespaceName.test(namespace);
};

const setObjectNamesRouteInjectable = getRouteInjectable({
  id: "set-object-names-route",

  instantiate: (di) => {
    const streams = di.inject(objectNamesStreamsInjectable);

    return clusterRoute({
      method: "post",
      path: `${apiPrefix}${objectNamesPath}/{id}`,
    })(({ cluster, params, payload }) => {
      const stream = streams.get(cluster, params.id);

      if (!stream) return { error: "There is no such stream", statusCode: 404 };
      if (!Array.isArray(payload)) return { error: "The lists are not an array", statusCode: 400 };

      stream.follow(payload.filter(isNameList).map(({ kind, namespace }) => ({ kind, namespace })));

      return { response: {} };
    });
  },
});

export default setObjectNamesRouteInjectable;
