/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observer } from "mobx-react";
import { Checkbox } from "../../checkbox";
import styles from "./controls.module.scss";
import { DownloadLogsDropdown } from "./download-logs-dropdown";
import downloadStyles from "./download-logs-dropdown.module.scss";

import type { LogTabViewModel } from "./logs-view-model";

export interface LogControlsProps {
  model: LogTabViewModel;
}

export const LogControls = observer(({ model }: LogControlsProps) => {
  const tabData = model.logTabData.get();

  if (!tabData) {
    return null;
  }

  const logs = model.timestampSplitLogs.get();
  const { showTimestamps, showPrevious: previous, showWordWrap } = tabData;
  const since = logs.length ? logs[0][0] : null;

  const toggleTimestamps = () => {
    model.updateLogPreferences({ showTimestamps: !showTimestamps });
  };

  const togglePrevious = () => {
    // Keep this choice per-tab; it should not become a persisted global default.
    model.updateLogTabData({ showPrevious: !previous });
    model.reloadLogs();
  };

  const toggleWordWrap = () => {
    model.updateLogPreferences({ showWordWrap: !showWordWrap });
  };

  return (
    <div className={styles.controls} data-testid="log-controls">
      <div>
        {since && (
          <span>
            Logs from <b>{new Date(since).toLocaleString()}</b>
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <Checkbox
          label="Show timestamps"
          value={showTimestamps}
          onChange={toggleTimestamps}
          className="show-timestamps"
        />
        <Checkbox label="Word wrap" value={showWordWrap} onChange={toggleWordWrap} className="show-word-wrap" />
        <Checkbox
          label="Show previous terminated container"
          value={previous}
          onChange={togglePrevious}
          className="show-previous"
        />

        <button
          type="button"
          className={downloadStyles.dropdown}
          onClick={model.clearVisibleLogs}
          disabled={logs.length === 0}
          data-testid="clear-logs"
        >
          Clear
        </button>
        <DownloadLogsDropdown
          disabled={logs.length === 0}
          downloadVisibleLogs={model.downloadLogs}
          downloadAllLogs={model.downloadAllLogs}
        />
      </div>
    </div>
  );
});
