/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

interface ProxyUrlParts {
  /** With the `://`, and empty when the URL has none, which the tools written in Go take for `http://`. */
  scheme: string;
  /** As it is in the URL, so percent-encoded. */
  username: string;
  /** As it is in the URL, so percent-encoded. */
  password: string;
  /** The host with the port and whatever follows it. */
  rest: string;
}

/**
 * Splits the text rather than parses it with `URL`, so that the rest of what the user typed stays as it is, and so that
 * the password is found in a URL that is not valid too. A proxy has no path that could hold an `@`, so the last one ends
 * the credentials, whatever characters of the password are not encoded.
 */
const splitProxyUrl = (proxyUrl: string): ProxyUrlParts => {
  const [, scheme = "", remainder = ""] = /^([a-z][a-z\d+.-]*:\/\/)?(.*)$/is.exec(proxyUrl.trim()) ?? [];
  const at = remainder.lastIndexOf("@");
  const credentials = remainder.slice(0, Math.max(at, 0));
  const colon = credentials.indexOf(":");

  return {
    scheme,
    username: colon === -1 ? credentials : credentials.slice(0, colon),
    password: colon === -1 ? "" : credentials.slice(colon + 1),
    rest: remainder.slice(at + 1),
  };
};

const joinProxyUrl = ({ scheme, username, password, rest }: ProxyUrlParts) => {
  const credentials = password ? `${username}:${password}` : username;

  return `${scheme}${credentials && `${credentials}@`}${rest}`;
};

/** The password in the URL, decoded, or `undefined` when there is none. */
export const passwordOfProxyUrl = (proxyUrl: string): string | undefined => {
  const { password } = splitProxyUrl(proxyUrl);

  try {
    return decodeURIComponent(password) || undefined;
  } catch {
    // A `%` that does not encode anything, so the password was typed as it is.
    return password;
  }
};

export const withoutProxyPassword = (proxyUrl: string): string =>
  joinProxyUrl({ ...splitProxyUrl(proxyUrl), password: "" });

/** The URL with the password in it, percent-encoded. */
export const withProxyPassword = (proxyUrl: string, password: string): string =>
  joinProxyUrl({ ...splitProxyUrl(proxyUrl), password: encodeURIComponent(password) });

const proxyProtocols = new Set(["http:", "https:", "socks:", "socks5:", "socks5h:"]);

/**
 * The scheme, the host and the port, which a password belongs to, or `undefined` when the URL is not one of a proxy.
 * Not `origin`, which is `null` for the scheme of a SOCKS proxy.
 */
export const addressOfProxyUrl = (proxyUrl: string): string | undefined => {
  const { scheme, rest } = splitProxyUrl(proxyUrl);

  try {
    const { host, protocol } = new URL(`${scheme || "http://"}${rest}`);

    return proxyProtocols.has(protocol) && host ? `${protocol}//${host.toLowerCase()}` : undefined;
  } catch {
    return undefined;
  }
};
