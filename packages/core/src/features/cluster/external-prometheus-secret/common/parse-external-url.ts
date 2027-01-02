/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * Parses the URL of a Prometheus API that the user typed. The credentials have to stay out of it, because the URL is
 * stored in clear text.
 */
export const parseExternalPrometheusUrl = (externalUrl: string): URL => {
  let url: URL;

  try {
    url = new URL(externalUrl);
  } catch {
    throw new Error("The external URL of Prometheus is not a valid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Unsupported protocol of the external URL of Prometheus: "${url.protocol}"`);
  }

  if (url.username || url.password) {
    throw new Error("The external URL of Prometheus must not contain a user name or a password");
  }

  return url;
};
