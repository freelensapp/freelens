/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withTimeout } from "../../../common/fetch/timeout-controller";

export interface SharedLookupOptions {
  /**
   * How long a lookup may take before it counts as failed.
   */
  readonly timeoutMs: number;
  /**
   * How long what a lookup found is kept.
   */
  readonly keptMs: number;
  /**
   * How long no lookup is sent after one that failed.
   */
  readonly retryMs: number;
  readonly onFailure: (error: unknown) => void;
}

/**
 * Gives what `find` found for the key, or `undefined` when it failed. It never rejects.
 */
export type SharedLookup<T> = (key: string, find: (signal: AbortSignal) => Promise<T>) => Promise<T | undefined>;

async function findWithin<T>(timeoutMs: number, find: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const timeout = withTimeout(timeoutMs);
  // Not every request can be aborted, so the lookup is also left behind once the time is up.
  const timedOut = new Promise<never>((_resolve, reject) => {
    timeout.signal.addEventListener("abort", () => reject(timeout.signal.reason));
  });

  try {
    return await Promise.race([find(timeout.signal), timedOut]);
  } finally {
    timeout.done();
  }
}

/**
 * Remembers the lookup of the last key, the one that still runs included, so that calls made at the same time share
 * it. A lookup that fails after an earlier one for the same key succeeded gives what the earlier one found.
 */
export const createSharedLookup = <T>(options: SharedLookupOptions): SharedLookup<T> => {
  const { timeoutMs, keptMs, retryMs, onFailure } = options;
  let last: { key: string; validUntil: number; result: Promise<T | undefined> } | undefined;

  return (key, find) => {
    const previous = last?.key === key ? last : undefined;

    if (previous && Date.now() < previous.validUntil) {
      return previous.result;
    }

    const lookup = {
      key,
      validUntil: Number.POSITIVE_INFINITY,
      result: previous?.result ?? Promise.resolve(undefined),
    };

    lookup.result = findWithin(timeoutMs, find).then(
      (found) => {
        lookup.validUntil = Date.now() + keptMs;

        return found;
      },
      (error) => {
        lookup.validUntil = Date.now() + retryMs;
        onFailure(error);

        return previous?.result;
      },
    );
    last = lookup;

    return lookup.result;
  };
};
