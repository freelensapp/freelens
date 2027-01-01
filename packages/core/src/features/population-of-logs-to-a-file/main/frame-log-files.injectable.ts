/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { observe } from "mobx";
import { MESSAGE } from "triple-beam";
import clusterFramesInjectable from "../../../common/cluster-frames.injectable";
import ipcFileLoggerInjectable from "./ipc-file-logger.injectable";
import logFileIdOfSenderInjectable from "./log-file-id-of-sender.injectable";
import { toSenderKey } from "./log-sender";
import { parseLogEntry } from "./parse-log-entry";

import type { LogSender } from "./log-sender";
import type { FrameLogEntry } from "./parse-log-entry";

/**
 * How long main holds the lines of a frame it does not know yet. A cluster
 * frame logs before it tells main which cluster it shows, and main writes
 * those lines once `clusterFrames` has the frame.
 */
export const heldLinesTimeoutMs = 60_000;

/** The most lines main holds for one frame; later ones are dropped. */
export const maxHeldLinesPerFrame = 1_000;

/** The most UTF-16 code units of lines main holds for one frame. */
export const maxHeldCharactersPerFrame = 1024 * 1024;

/** The most frames main holds lines for; a new one drops the oldest. */
export const maxFramesWithHeldLines = 16;

/** The most warnings about frames main logs; after them, one more says it stops. */
export const maxFrameWarnings = 100;

export interface FrameLogFiles {
  write: (sender: LogSender | undefined, entry: unknown) => void;
  close: (sender: LogSender | undefined) => void;
  closeAll: () => void;
}

interface HeldLines {
  sender: LogSender;
  entries: FrameLogEntry[];
  characters: number;
  dropped: number;
  timeout: ReturnType<typeof setTimeout>;
}

const charactersOf = (entry: FrameLogEntry) => entry.message.length + entry[MESSAGE].length;

/**
 * Writes the lines of the frames to their log files. Main decides the file
 * from the sender, and accepts only an entry of the expected shape.
 */
const frameLogFilesInjectable = getInjectable({
  id: "frame-log-files",
  instantiate: (di): FrameLogFiles => {
    const ipcFileLogger = di.inject(ipcFileLoggerInjectable);
    const logFileIdOfSender = di.inject(logFileIdOfSenderInjectable);
    const clusterFrames = di.inject(clusterFramesInjectable);
    const logger = di.inject(loggerInjectionToken);

    const heldLinesBySender = new Map<string, HeldLines>();
    const warnings = new Set<string>();

    const warnOnce = (key: string, message: string) => {
      if (warnings.has(key)) {
        return;
      }

      if (warnings.size >= maxFrameWarnings) {
        if (warnings.size === maxFrameWarnings) {
          warnings.add("stopped");
          logger.warn(
            `[IPC-FILE-LOGGER]: logged ${maxFrameWarnings} warnings about the log lines of frames, and logs no more`,
          );
        }

        return;
      }

      warnings.add(key);
      logger.warn(`[IPC-FILE-LOGGER]: ${message}`);
    };

    const forget = (key: string) => {
      const heldLines = heldLinesBySender.get(key);

      if (heldLines) {
        clearTimeout(heldLines.timeout);
        heldLinesBySender.delete(key);
      }

      return heldLines;
    };

    const drop = (key: string, reason: string) => {
      const heldLines = forget(key);

      if (heldLines) {
        const count = heldLines.entries.length + heldLines.dropped;

        warnOnce(
          `unknown:${key}`,
          `dropped ${count} log lines of the frame ${key}, which main does not know: ${reason}; further lines of this frame are dropped without a warning`,
        );
      }
    };

    const release = (key: string, fileId: string) => {
      const heldLines = forget(key);

      if (!heldLines) {
        return;
      }

      for (const entry of heldLines.entries) {
        ipcFileLogger.log({ fileId, entry });
      }

      if (heldLines.dropped > 0) {
        warnOnce(
          `overflow:${key}`,
          `dropped ${heldLines.dropped} log lines of the frame ${key} that came before main knew it as ${fileId}`,
        );
      }
    };

    const hold = (key: string, sender: LogSender, entry: FrameLogEntry) => {
      let heldLines = heldLinesBySender.get(key);

      if (!heldLines) {
        if (heldLinesBySender.size >= maxFramesWithHeldLines) {
          const [oldestKey] = heldLinesBySender.keys();

          drop(oldestKey, `main holds the lines of ${maxFramesWithHeldLines} frames at most`);
        }

        heldLines = {
          sender,
          entries: [],
          characters: 0,
          dropped: 0,
          timeout: setTimeout(
            () => drop(key, `it was not known after ${heldLinesTimeoutMs / 1000} s`),
            heldLinesTimeoutMs,
          ),
        };
        heldLinesBySender.set(key, heldLines);
      }

      const characters = charactersOf(entry);

      if (
        heldLines.entries.length >= maxHeldLinesPerFrame ||
        heldLines.characters + characters > maxHeldCharactersPerFrame
      ) {
        heldLines.dropped += 1;

        return;
      }

      heldLines.entries.push(entry);
      heldLines.characters += characters;
    };

    // A cluster frame becomes known when it tells main its cluster, after its first lines
    observe(clusterFrames, (change) => {
      if (change.type !== "add" && change.type !== "update") {
        return;
      }

      const key = toSenderKey(change.newValue);
      const heldLines = heldLinesBySender.get(key);
      const fileId = heldLines && logFileIdOfSender(heldLines.sender);

      if (fileId) {
        release(key, fileId);
      }
    });

    return {
      write: (sender, value) => {
        if (!sender) {
          warnOnce("no-sender", "dropped log lines without a sender");

          return;
        }

        const key = toSenderKey(sender);
        const { entry, error } = parseLogEntry(value);

        if (error !== undefined) {
          warnOnce(
            `refused:${key}`,
            `refused a log line of the frame ${key}, because ${error}; further refusals of this frame are not logged`,
          );

          return;
        }

        const fileId = logFileIdOfSender(sender);

        if (!fileId) {
          hold(key, sender, entry);

          return;
        }

        release(key, fileId);
        ipcFileLogger.log({ fileId, entry });
      },

      close: (sender) => {
        if (!sender) {
          return;
        }

        const key = toSenderKey(sender);
        const fileId = logFileIdOfSender(sender);

        if (fileId) {
          release(key, fileId);
          ipcFileLogger.close(fileId);
        } else {
          drop(key, "it closed its log file before main knew it");
        }
      },

      closeAll: () => {
        for (const key of [...heldLinesBySender.keys()]) {
          forget(key);
        }

        ipcFileLogger.closeAll();
      },
    };
  },
});

export default frameLogFilesInjectable;
