/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import {
  chromiumProxyServerOf,
  proxyRulesOfPacResult,
  sessionProxyBypassRules,
  sessionProxyConfigOf,
} from "./session-proxy-config";

describe("the proxy of the session of Electron", () => {
  it("uses the proxy of the preferences, with the local addresses bypassed", () => {
    expect(sessionProxyConfigOf("http://proxy.acme.org:8080", "")).toEqual({
      mode: "fixed_servers",
      proxyRules: "http://proxy.acme.org:8080",
      proxyBypassRules: sessionProxyBypassRules,
    });
  });

  it("prefers the proxy of the preferences to the system proxy", () => {
    expect(sessionProxyConfigOf("socks5://127.0.0.1:1080", "system.acme.org:3128")).toMatchObject({
      proxyRules: "socks5://127.0.0.1:1080",
    });
  });

  it("keeps the system proxy without a preference", () => {
    expect(sessionProxyConfigOf(undefined, "system.acme.org:3128")).toEqual({
      mode: "fixed_servers",
      proxyRules: "system.acme.org:3128",
      proxyBypassRules: sessionProxyBypassRules,
    });
    expect(sessionProxyConfigOf("", "")).toEqual({ mode: "direct" });
  });

  it("keeps the system proxy when Chromium cannot use the preference", () => {
    expect(sessionProxyConfigOf("ftp://proxy.acme.org", "")).toEqual({ mode: "direct" });
    expect(sessionProxyConfigOf("not a url", "system.acme.org:3128")).toMatchObject({
      proxyRules: "system.acme.org:3128",
    });
  });

  it("leaves out the credentials and the path, which Chromium does not take", () => {
    expect(chromiumProxyServerOf("http://user:secret@proxy.acme.org:8080/some/path")).toBe(
      "http://proxy.acme.org:8080",
    );
  });

  it("names the SOCKS schemes of the preference as Chromium does", () => {
    expect(chromiumProxyServerOf("socks5h://proxy.acme.org:1080")).toBe("socks5://proxy.acme.org:1080");
    expect(chromiumProxyServerOf("socks://proxy.acme.org:1080")).toBe("socks5://proxy.acme.org:1080");
    expect(chromiumProxyServerOf("https://proxy.acme.org")).toBe("https://proxy.acme.org");
  });

  it("turns the answer of resolveProxy into proxy rules", () => {
    expect(proxyRulesOfPacResult("DIRECT")).toBe("");
    expect(proxyRulesOfPacResult("PROXY proxy.acme.org:3128; HTTPS secure.acme.org:443; DIRECT")).toBe(
      "proxy.acme.org:3128,https://secure.acme.org:443",
    );
  });
});
