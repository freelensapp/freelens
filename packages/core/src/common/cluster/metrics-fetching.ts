/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ClusterPreferences } from "../cluster-types";

export const isMetricsFetchingEnabled = (
  { fetchMetrics }: Pick<ClusterPreferences, "fetchMetrics">,
  fetchMetricsByDefault: boolean,
) => fetchMetrics ?? fetchMetricsByDefault;
