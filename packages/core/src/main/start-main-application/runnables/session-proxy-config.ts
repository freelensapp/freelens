/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ProxyConfig } from "electron";

/**
 * What the session reaches without a proxy: the address of the frames of the
 * application, which freelens-proxy serves, and the local host.
 */
export const sessionProxyBypassRules = [
  "<local>",
  "renderer.freelens.app",
  ".renderer.freelens.app",
  "127.0.0.1/8",
  "[::1]",
].join(",");

/**
 * The schemes of the HTTP Proxy preference, as Chromium names them. `socks:`
 * and `socks5h:` are SOCKS5 for the dispatcher of main, so they are here too;
 * Chromium always sends the host name to a SOCKS5 proxy.
 */
const chromiumSchemes: Partial<Record<string, string>> = {
  "http:": "http",
  "https:": "https",
  "socks:": "socks5",
  "socks5:": "socks5",
  "socks5h:": "socks5",
};

/**
 * The proxy of the HTTP Proxy preference as a server of the `proxyRules` of
 * Chromium, or `undefined` when Chromium cannot use it. Chromium takes no
 * credentials and no path in a proxy rule, so they are left out.
 */
export const chromiumProxyServerOf = (httpsProxy: string): string | undefined => {
  let url: URL;

  try {
    url = new URL(httpsProxy);
  } catch {
    return undefined;
  }

  const scheme = chromiumSchemes[url.protocol];

  return scheme && url.hostname ? `${scheme}://${url.host}` : undefined;
};

/**
 * `resolveProxy` returns a PAC-format string (e.g. "DIRECT" or "PROXY host:port; DIRECT").
 * It cannot be fed directly into `setProxy` with `mode: "fixed_servers"`, whose `proxyRules`
 * expects server specs like "host:port" or "https=host:port". Passing "DIRECT" there makes
 * Chromium route all non-local traffic through a phantom proxy named "DIRECT", which breaks
 * every external request with ERR_PROXY_CONNECTION_FAILED.
 */
export const proxyRulesOfPacResult = (pacResult: string) =>
  pacResult
    .split(";")
    .map((entry) => entry.trim())
    .filter((entry) => entry && entry.toUpperCase() !== "DIRECT")
    .map((entry) =>
      entry
        .replace(/^PROXY\s+/i, "")
        .replace(/^HTTPS\s+/i, "https://")
        .replace(/^SOCKS5\s+/i, "socks5://")
        .replace(/^SOCKS4\s+/i, "socks4://")
        .replace(/^SOCKS\s+/i, "socks://"),
    )
    .join(",");

/**
 * The proxy of the session of Electron: the one of the HTTP Proxy preference
 * when it is set and Chromium can use it, otherwise the system proxy the
 * session started with, as `proxyRulesOfPacResult` gives it; both with the
 * local addresses bypassed. No proxy at all is a direct connection.
 */
export const sessionProxyConfigOf = (httpsProxy: string | undefined, systemProxyRules: string): ProxyConfig => {
  const proxyRules = (httpsProxy && chromiumProxyServerOf(httpsProxy)) || systemProxyRules;

  return proxyRules === ""
    ? { mode: "direct" }
    : { mode: "fixed_servers", proxyRules, proxyBypassRules: sessionProxyBypassRules };
};
