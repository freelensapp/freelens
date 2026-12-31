/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { addressOfProxyUrl, passwordOfProxyUrl, withoutProxyPassword, withProxyPassword } from "../proxy-url";

describe("the URL of an HTTP proxy", () => {
  it.each([
    ["http://user:pass@proxy:8080", "http://user@proxy:8080", "pass"],
    ["http://user:p%40s%2Fs@proxy:8080/", "http://user@proxy:8080/", "p@s/s"],
    ["http://user:p@s/s#1@proxy:8080", "http://user@proxy:8080", "p@s/s#1"],
    ["http://user:100%@proxy:8080", "http://user@proxy:8080", "100%"],
    ["http://user:a:b@proxy:8080", "http://user@proxy:8080", "a:b"],
    ["http://:pass@proxy:8080", "http://proxy:8080", "pass"],
    ["socks5h://user:pass@[::1]:1080", "socks5h://user@[::1]:1080", "pass"],
    ["user:pass@proxy:8080", "user@proxy:8080", "pass"],
    [" http://user:pass@proxy:8080 ", "http://user@proxy:8080", "pass"],
    ["http://user:@proxy:8080", "http://user@proxy:8080", undefined],
    ["http://user@proxy:8080", "http://user@proxy:8080", undefined],
    ["http://proxy:8080", "http://proxy:8080", undefined],
    ["proxy:8080", "proxy:8080", undefined],
    ["", "", undefined],
  ])("%s has the password apart from the rest", (url, rest, password) => {
    expect(withoutProxyPassword(url)).toBe(rest);
    expect(passwordOfProxyUrl(url)).toBe(password);
  });

  it.each(["pass", "p@s/s#1?", "100%", "a:b", "zażółć", " with spaces "])(
    "gets the password %j percent-encoded, as a parser of URLs reads it back",
    (password) => {
      const url = withProxyPassword("http://user@proxy:8080", password);
      const parsed = new URL(url);

      expect(decodeURIComponent(parsed.password)).toBe(password);
      expect(parsed.username).toBe("user");
      expect(parsed.host).toBe("proxy:8080");
      expect(passwordOfProxyUrl(url)).toBe(password);
      expect(withoutProxyPassword(url)).toBe("http://user@proxy:8080");
    },
  );

  it.each([
    ["http://user:pass@Proxy.example.com:8080/path", "http://proxy.example.com:8080"],
    ["http://proxy.example.com:80", "http://proxy.example.com"],
    ["SOCKS5://user@Proxy.example.com:1080", "socks5://proxy.example.com:1080"],
    ["proxy.example.com:8080", "http://proxy.example.com:8080"],
    ["ftp://proxy.example.com", undefined],
    ["http://", undefined],
    ["", undefined],
  ])("%s has the address %s", (url, address) => {
    expect(addressOfProxyUrl(url)).toBe(address);
  });
});
