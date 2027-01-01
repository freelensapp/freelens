/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { BaseFetcher } from "tuf-js";
// The updater tells "no newer root" from a failure by this class, which the
// index of tuf-js does not export.
import { DownloadHTTPError } from "tuf-js/dist/error.js";

import type { FetchResponse } from "@freelensapp/json-api";

import type { ProxyFetch } from "../../../../main/fetch/proxy-fetch.injectable";

/**
 * The message of an error with the messages of its causes, which is where
 * undici puts what went wrong: `fetch failed` alone says nothing.
 */
export const describeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error ? error.cause : undefined;

  return cause === undefined ? message : `${message}: ${describeError(cause)}`;
};

/**
 * A download from the TUF repository of Sigstore that failed for a reason of
 * the network, the proxy or the server, rather than of what it downloaded.
 */
export class SigstoreUnreachableError extends Error {
  constructor(
    readonly url: string,
    cause: unknown,
  ) {
    super(`cannot download ${url}: ${describeError(cause)}`, { cause });
    this.name = "SigstoreUnreachableError";
  }
}

export interface ProxyFetchTufFetcherOptions {
  /** how long one attempt may take, its body included, in milliseconds */
  timeout?: number;
  /** how many times a request is repeated after a network error or a 5xx */
  retries?: number;
}

/**
 * Statuses with which the repository answers for a file it does not have, as
 * for the next version of the root. The updater expects them.
 */
const missingStatuses = new Set([403, 404]);

/**
 * The fetcher of tuf-js through `proxyFetch`, so that the metadata of Sigstore
 * is downloaded as everything else of the application: through the proxy of
 * the preferences, and with its certificate authorities.
 *
 * The updater wraps some of the errors of a fetcher into errors of its own
 * that keep only the message, so the fetcher records the first download that
 * failed for a reason of the network in {@link unreachable}, for the caller to
 * tell it from a failure of TUF.
 */
export class ProxyFetchTufFetcher extends BaseFetcher {
  unreachable: SigstoreUnreachableError | undefined;

  private readonly timeout: number;
  private readonly retries: number;

  constructor(
    private readonly proxyFetch: ProxyFetch,
    { timeout = 10_000, retries = 2 }: ProxyFetchTufFetcherOptions = {},
  ) {
    super();
    this.timeout = timeout;
    this.retries = retries;
  }

  async fetch(url: string): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
    for (let attempt = 0; ; attempt++) {
      const isLastAttempt = attempt >= this.retries;
      let response: FetchResponse;

      try {
        response = await this.proxyFetch(url, { signal: AbortSignal.timeout(this.timeout) });
      } catch (error) {
        if (isLastAttempt) {
          throw this.recordUnreachable(url, error);
        }

        continue;
      }

      if (response.ok && response.body) {
        return this.watched(url, response.body as ReadableStream<Uint8Array<ArrayBuffer>>);
      }

      await response.body?.cancel().catch(() => undefined);

      if (response.status >= 500 && !isLastAttempt) {
        continue;
      }

      const error = new DownloadHTTPError(`Failed to download ${url}`, response.status);

      if (!missingStatuses.has(response.status)) {
        this.recordUnreachable(url, `the server answered ${response.status} ${response.statusText}`.trim());
      }

      throw error;
    }
  }

  private recordUnreachable(url: string, cause: unknown) {
    const error = new SigstoreUnreachableError(url, cause);

    this.unreachable ??= error;

    return error;
  }

  /**
   * The body as it arrives, with a failure while it is read, such as a
   * connection that breaks or the timeout, recorded as one of the network.
   */
  private watched(url: string, body: ReadableStream<Uint8Array<ArrayBuffer>>) {
    const reader = body.getReader();

    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull: async (controller) => {
        try {
          const { done, value } = await reader.read();

          if (done) {
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          controller.error(this.recordUnreachable(url, error));
        }
      },
      cancel: (reason) => reader.cancel(reason),
    });
  }
}
