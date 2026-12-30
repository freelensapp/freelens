/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import getHttpsProxyInjectable from "../../../features/proxy-password/main/get-https-proxy.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import execHelmEnvInjectable from "./exec-env.injectable";

describe("the environment of helm", () => {
  let httpsProxy: string | undefined;
  let getEnv: () => Partial<Record<string, string>>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    vi.stubEnv("HTTPS_PROXY", undefined);
    di.unoverride(execHelmEnvInjectable);
    di.permitSideEffects(execHelmEnvInjectable);
    di.override(getHttpsProxyInjectable, () => () => httpsProxy);

    const env = di.inject(execHelmEnvInjectable);

    getEnv = () => env.get();
  });

  afterEach(() => vi.unstubAllEnvs());

  it("has the proxy of the preferences with its password, and the changed one after a change", () => {
    httpsProxy = "http://user:first@proxy.example.com:8080";
    expect(getEnv().HTTPS_PROXY).toBe(httpsProxy);

    httpsProxy = "http://user:second@proxy.example.com:8080";
    expect(getEnv().HTTPS_PROXY).toBe(httpsProxy);
  });

  it("keeps the proxy of the environment of Freelens", () => {
    vi.stubEnv("HTTPS_PROXY", "http://some-proxy:3128");
    httpsProxy = "http://user:first@proxy.example.com:8080";

    expect(getEnv().HTTPS_PROXY).toBe("http://some-proxy:3128");
  });
});
