/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observer } from "mobx-react";
import { ProxyFields } from "../../../features/proxy-password/renderer/proxy-fields";
import { InputValidators } from "../input";

import type { Cluster } from "../../../common/cluster/cluster";

export interface ClusterProxySettingProps {
  cluster: Cluster;
}

export const ClusterProxySetting = observer(({ cluster }: ClusterProxySettingProps) => (
  <ProxyFields
    owner={{ kind: "cluster", clusterId: cluster.id }}
    url={cluster.preferences.httpsProxy || ""}
    saveUrl={(url) => (cluster.preferences.httpsProxy = url)}
    id="http-proxy"
    placeholder="http://<address>:<port>"
    validators={InputValidators.isUrl}
  >
    Proxy for the connections of the views of this cluster to its Kubernetes API. Takes an http://, https:// or
    socks5:// URL. A proxy-url in the kubeconfig takes precedence. It is also HTTPS_PROXY in the terminal of this
    cluster, with the password. Reconnect the cluster and reopen its terminal after changing it.
  </ProxyFields>
));
