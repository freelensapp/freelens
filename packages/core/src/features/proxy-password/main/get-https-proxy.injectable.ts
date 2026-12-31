/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import httpsProxyConfigurationInjectable from "../../user-preferences/common/https-proxy.injectable";
import proxyPasswordsInjectable from "./proxy-passwords.injectable";

import type { Cluster } from "../../../common/cluster/cluster";

/**
 * The URL of the HTTP proxy with its password: the one of the settings of the cluster, or the one of the preferences
 * without a cluster. Everything in main that uses a proxy gets it here, as the settings do not have the password.
 */
export type GetHttpsProxy = (cluster?: Cluster) => string | undefined;

const getHttpsProxyInjectable = getInjectable({
  id: "get-https-proxy",
  instantiate: (di): GetHttpsProxy => {
    const applicationHttpsProxy = di.inject(httpsProxyConfigurationInjectable);

    return (cluster) => {
      const url = cluster ? cluster.preferences.httpsProxy : applicationHttpsProxy.get();

      if (!url) {
        return url;
      }

      return di
        .inject(proxyPasswordsInjectable)
        .complete(cluster ? { kind: "cluster", clusterId: cluster.id } : { kind: "application" }, url);
    };
  },
});

export default getHttpsProxyInjectable;
