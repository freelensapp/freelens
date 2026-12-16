/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import fetchInjectable from "../../../common/fetch/fetch.injectable";
import { withTimeout } from "../../../common/fetch/timeout-controller";

export type ValidateWeblink = (url: string, signal: AbortSignal) => Promise<"available" | "unavailable">;

const validateWeblinkInjectable = getInjectable({
  id: "validate-weblink",
  instantiate: (di): ValidateWeblink => {
    const fetch = di.inject(fetchInjectable);

    return async (url, signal) => {
      const timeout = withTimeout(20_000);
      // The caller's signal lives as long as the link and serves every check of it, so the listener is removed once
      // the check is done.
      const abort = () => timeout.abort();

      if (signal.aborted) {
        abort();
      } else {
        signal.addEventListener("abort", abort);
      }

      try {
        const res = await fetch(url, {
          signal: timeout.signal,
        });

        if (res.status >= 200 && res.status < 500) {
          return "available";
        }
      } catch {
        // ignore
      } finally {
        signal.removeEventListener("abort", abort);
        timeout.abort();
      }

      return "unavailable";
    };
  },
  causesSideEffects: true,
});

export default validateWeblinkInjectable;
