/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import getHttpsProxyInjectable from "../../../features/proxy-password/main/get-https-proxy.injectable";

const execHelmEnvInjectable = getInjectable({
  id: "exec-helm-env",
  instantiate: (di) => {
    const getHttpsProxy = di.inject(getHttpsProxyInjectable);

    return computed(() => {
      const { HTTPS_PROXY = getHttpsProxy(), ...env } = process.env;

      return { HTTPS_PROXY, ...env } as Partial<Record<string, string>>;
    });
  },
  causesSideEffects: true,
});

export default execHelmEnvInjectable;
