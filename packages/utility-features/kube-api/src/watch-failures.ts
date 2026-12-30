/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

interface WatchFailure {
  /**
   * What failed: the kind of failure, with the status for an error response.
   */
  readonly failure: string;
  /**
   * The failures since the first one that were logged at debug only.
   */
  readonly repeats: number;
}

/**
 * The failures of the watches of one resource, one entry per namespace (`""`
 * for none), so that a watch that keeps failing the same way is logged at its
 * level once and at debug after that.
 *
 * An entry lives from the first failure until the watch of its namespace works
 * again or stops, so there are never more entries than watched namespaces.
 */
export class WatchFailures {
  private readonly failures = new Map<string, WatchFailure>();

  /**
   * Records a failure. Returns `false` for a repeat of the last failure of the
   * namespace, which is to be logged at debug only, and `true` for a first or
   * a different one.
   */
  failed(namespace: string, failure: string): boolean {
    const last = this.failures.get(namespace);

    if (last?.failure === failure) {
      this.failures.set(namespace, { failure, repeats: last.repeats + 1 });

      return false;
    }

    this.failures.set(namespace, { failure, repeats: last?.repeats ?? 0 });

    return true;
  }

  /**
   * Forgets the failures of a namespace whose watch works again. Returns how
   * many of them were logged at debug only, or `undefined` when the watch had
   * not failed.
   */
  recovered(namespace: string): number | undefined {
    const last = this.failures.get(namespace);

    this.failures.delete(namespace);

    return last?.repeats;
  }

  /**
   * Forgets the failures of a namespace whose watch stopped.
   */
  stopped(namespace: string): void {
    this.failures.delete(namespace);
  }
}

const watchFailuresByApi = new WeakMap<object, WatchFailures>();

/**
 * The failures of the watches of `api`. They are kept outside the instance,
 * so that the public shape of `KubeApi` does not change, and they go with it.
 */
export function getWatchFailures(api: object): WatchFailures {
  let failures = watchFailuresByApi.get(api);

  if (!failures) {
    failures = new WatchFailures();
    watchFailuresByApi.set(api, failures);
  }

  return failures;
}
