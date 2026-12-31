/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/** The origin that the token of a direct URL belongs to, or `undefined` when no request can be sent to the URL. */
export const originOfDirectUrl = (directUrl: string | undefined): string | undefined => {
  if (!directUrl) {
    return undefined;
  }

  try {
    const { origin, protocol } = new URL(directUrl);

    return protocol === "http:" || protocol === "https:" ? origin : undefined;
  } catch {
    return undefined;
  }
};
