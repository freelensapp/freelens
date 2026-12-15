/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { runInAction } from "mobx";
import { MESSAGE } from "triple-beam";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import clusterFramesInjectable from "../../../common/cluster-frames.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import closeIpcFileLoggingListenerInjectable from "./close-ipc-logging-listener.injectable";
import createIpcFileLoggerTransportInjectable from "./create-ipc-file-transport.injectable";
import {
  heldLinesTimeoutMs,
  maxFramesWithHeldLines,
  maxFrameWarnings,
  maxHeldCharactersPerFrame,
  maxHeldLinesPerFrame,
} from "./frame-log-files.injectable";
import ipcLoggingListenerInjectable from "./ipc-logging-listener.injectable";
import isRootFrameInjectable from "./is-root-frame.injectable";
import stopIpcLoggingInjectable from "./stop-ipc-logging.injectable";

import type { Logger } from "@freelensapp/logger";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type { ClusterFrameInfo } from "../../../common/cluster-frames.injectable";
import type { LogSender } from "./log-sender";

const rootFrame: LogSender = { processId: 1, frameId: 1 };
const clusterFrame: LogSender = { processId: 2, frameId: 7 };
const otherClusterFrame: LogSender = { processId: 3, frameId: 7 };
const unknownFrame: LogSender = { processId: 2, frameId: 9 };

const entryWith = (text: string) => ({ level: "info", message: text, internalMessage: `info: ${text}` });

describe("log files of the frames in main", () => {
  let di: DiContainer;
  let transports: Map<string, { log: Mock; close: Mock }>;
  let createTransport: Mock;
  let warn: Mock;
  let clusterFrames: Map<string, ClusterFrameInfo>;
  let send: (entry: unknown, sender?: LogSender) => void;
  let close: (sender?: LogSender) => void;

  const linesIn = (fileId: string) =>
    transports.get(fileId)?.log.mock.calls.map(([entry]) => entry.message as string) ?? [];

  const setClusterFrame = (clusterId: string, frame: ClusterFrameInfo) =>
    runInAction(() => {
      clusterFrames.set(clusterId, frame);
    });

  beforeEach(() => {
    vi.useFakeTimers();

    di = getDiForUnitTesting();
    transports = new Map();
    createTransport = vi.fn((fileId: string) => {
      const transport = { log: vi.fn(), close: vi.fn() };

      transports.set(fileId, transport);

      return transport;
    });
    warn = vi.fn();

    di.override(createIpcFileLoggerTransportInjectable, () => createTransport);
    di.override(
      isRootFrameInjectable,
      () => (sender) => sender.processId === rootFrame.processId && sender.frameId === rootFrame.frameId,
    );
    di.override(
      loggerInjectionToken,
      () => ({ warn, info: vi.fn(), error: vi.fn(), debug: vi.fn(), silly: vi.fn() }) as Logger,
    );

    clusterFrames = di.inject(clusterFramesInjectable);
    setClusterFrame("some-cluster", clusterFrame);

    const { handler: logHandler } = di.inject(ipcLoggingListenerInjectable);
    const { handler: closeHandler } = di.inject(closeIpcFileLoggingListenerInjectable);

    send = (entry, sender) => logHandler(entry as any, sender);
    close = (sender) => closeHandler(undefined, sender);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("the file of a line", () => {
    it("is the file of the root frame for the root frame", () => {
      send(entryWith("some line"), rootFrame);

      expect(createTransport.mock.calls).toEqual([["renderer-root-frame"]]);
      expect(linesIn("renderer-root-frame")).toEqual(["some line"]);
    });

    it("is the file of the cluster for a frame main knows as that cluster's frame", () => {
      send(entryWith("some line"), clusterFrame);

      expect(createTransport.mock.calls).toEqual([["renderer-cluster-some-cluster-frame"]]);
      expect(linesIn("renderer-cluster-some-cluster-frame")).toEqual(["some line"]);
    });

    it("is chosen by the sender, whatever the entry carries", () => {
      send({ ...entryWith("some line"), fileId: "x/lens" }, rootFrame);

      expect(createTransport.mock.calls).toEqual([["renderer-root-frame"]]);
    });

    it("opens one transport for each file, and no other", () => {
      send(entryWith("first"), rootFrame);
      send(entryWith("second"), clusterFrame);
      send(entryWith("third"), rootFrame);
      send(entryWith("fourth"), clusterFrame);

      expect(createTransport).toHaveBeenCalledTimes(2);
      expect(linesIn("renderer-root-frame")).toEqual(["first", "third"]);
      expect(linesIn("renderer-cluster-some-cluster-frame")).toEqual(["second", "fourth"]);
    });

    it("gives the transport only the level, the message and the line", () => {
      send({ ...entryWith("some line"), fileId: "x/lens", filename: "lens.log", extra: { a: 1 } }, rootFrame);

      const [entry] = transports.get("renderer-root-frame")!.log.mock.calls[0];

      expect(Reflect.ownKeys(entry)).toEqual(["level", "message", MESSAGE]);
      expect(entry).toEqual({ level: "info", message: "some line", [MESSAGE]: "info: some line" });
    });
  });

  describe("a line of an unknown sender", () => {
    it("is not written to any file", () => {
      send(entryWith("some line"), unknownFrame);
      vi.advanceTimersByTime(heldLinesTimeoutMs);

      expect(createTransport).not.toHaveBeenCalled();
    });

    it("is dropped with one warning for the sender, not one for each line", () => {
      for (let i = 0; i < 10; i++) {
        send(entryWith(`line ${i}`), unknownFrame);
      }

      vi.advanceTimersByTime(heldLinesTimeoutMs);

      for (let i = 0; i < 10; i++) {
        send(entryWith(`late line ${i}`), unknownFrame);
      }

      vi.advanceTimersByTime(heldLinesTimeoutMs);

      expect(warn.mock.calls).toEqual([
        [
          "[IPC-FILE-LOGGER]: dropped 10 log lines of the frame 2:9, which main does not know: it was not known after 60 s; further lines of this frame are dropped without a warning",
        ],
      ]);
    });

    it("warns once for each unknown sender", () => {
      send(entryWith("some line"), unknownFrame);
      send(entryWith("some line"), { processId: 4, frameId: 4 });
      vi.advanceTimersByTime(heldLinesTimeoutMs);

      expect(warn).toHaveBeenCalledTimes(2);
    });

    it("is dropped when there is no sender", () => {
      send(entryWith("some line"));
      send(entryWith("some line"));

      expect(createTransport).not.toHaveBeenCalled();
      expect(warn.mock.calls).toEqual([["[IPC-FILE-LOGGER]: dropped log lines without a sender"]]);
    });
  });

  describe("the early lines of a cluster frame, sent before the frame tells main its cluster", () => {
    it("are written to the file of the cluster once main knows the frame, before its later lines", () => {
      send(entryWith("first"), unknownFrame);
      send(entryWith("second"), unknownFrame);

      expect(createTransport).not.toHaveBeenCalled();

      setClusterFrame("some-other-cluster", unknownFrame);
      send(entryWith("third"), unknownFrame);

      expect(linesIn("renderer-cluster-some-other-cluster-frame")).toEqual(["first", "second", "third"]);
      expect(warn).not.toHaveBeenCalled();
    });

    it("are written when a frame of the cluster is replaced by the sender, as on a reload", () => {
      send(entryWith("early line"), unknownFrame);
      setClusterFrame("some-cluster", unknownFrame);

      expect(linesIn("renderer-cluster-some-cluster-frame")).toEqual(["early line"]);
    });

    it("are written when main knows the frame just before the time runs out", () => {
      send(entryWith("early line"), unknownFrame);
      vi.advanceTimersByTime(heldLinesTimeoutMs - 1);
      setClusterFrame("some-other-cluster", unknownFrame);
      vi.advanceTimersByTime(1);

      expect(linesIn("renderer-cluster-some-other-cluster-frame")).toEqual(["early line"]);
      expect(warn).not.toHaveBeenCalled();
    });

    it("are dropped once the time runs out, and later lines of a frame that becomes known are written", () => {
      send(entryWith("early line"), unknownFrame);
      vi.advanceTimersByTime(heldLinesTimeoutMs);
      setClusterFrame("some-other-cluster", unknownFrame);
      send(entryWith("later line"), unknownFrame);

      expect(linesIn("renderer-cluster-some-other-cluster-frame")).toEqual(["later line"]);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it(`are held up to ${maxHeldLinesPerFrame} lines, and the rest is dropped with one warning`, () => {
      for (let i = 0; i < maxHeldLinesPerFrame + 5; i++) {
        send(entryWith(`line ${i}`), unknownFrame);
      }

      setClusterFrame("some-other-cluster", unknownFrame);

      const lines = linesIn("renderer-cluster-some-other-cluster-frame");

      expect(lines).toHaveLength(maxHeldLinesPerFrame);
      expect(lines.at(-1)).toBe(`line ${maxHeldLinesPerFrame - 1}`);
      expect(warn.mock.calls).toEqual([
        [
          "[IPC-FILE-LOGGER]: dropped 5 log lines of the frame 2:9 that came before main knew it as renderer-cluster-some-other-cluster-frame",
        ],
      ]);
    });

    it("are held up to a bound of characters", () => {
      const longText = "x".repeat(60 * 1024);
      const linesThatFit = Math.floor(maxHeldCharactersPerFrame / (longText.length + `info: ${longText}`.length));

      for (let i = 0; i < linesThatFit + 3; i++) {
        send(entryWith(longText), unknownFrame);
      }

      setClusterFrame("some-other-cluster", unknownFrame);

      expect(linesIn("renderer-cluster-some-other-cluster-frame")).toHaveLength(linesThatFit);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it(`are held for ${maxFramesWithHeldLines} frames at most, and a new frame drops the lines of the oldest`, () => {
      for (let frameId = 100; frameId < 100 + maxFramesWithHeldLines + 1; frameId++) {
        send(entryWith(`line of ${frameId}`), { processId: 5, frameId });
      }

      expect(warn.mock.calls).toEqual([
        [
          `[IPC-FILE-LOGGER]: dropped 1 log lines of the frame 5:100, which main does not know: main holds the lines of ${maxFramesWithHeldLines} frames at most; further lines of this frame are dropped without a warning`,
        ],
      ]);

      setClusterFrame("first", { processId: 5, frameId: 100 });
      setClusterFrame("second", { processId: 5, frameId: 101 });

      expect(linesIn("renderer-cluster-first-frame")).toEqual([]);
      expect(linesIn("renderer-cluster-second-frame")).toEqual(["line of 101"]);
    });

    it("are dropped with a warning when the frame closes its file before main knows it", () => {
      send(entryWith("early line"), unknownFrame);
      close(unknownFrame);
      setClusterFrame("some-other-cluster", unknownFrame);

      expect(createTransport).not.toHaveBeenCalled();
      expect(warn.mock.calls).toEqual([
        [
          "[IPC-FILE-LOGGER]: dropped 1 log lines of the frame 2:9, which main does not know: it closed its log file before main knew it; further lines of this frame are dropped without a warning",
        ],
      ]);
    });
  });

  describe("a close message", () => {
    beforeEach(() => {
      send(entryWith("some line"), rootFrame);
      send(entryWith("some line"), clusterFrame);
      setClusterFrame("some-other-cluster", otherClusterFrame);
      send(entryWith("some line"), otherClusterFrame);
    });

    it("closes only the file of the cluster frame that sends it", () => {
      close(clusterFrame);

      expect(transports.get("renderer-cluster-some-cluster-frame")!.close).toHaveBeenCalledTimes(1);
      expect(transports.get("renderer-cluster-some-other-cluster-frame")!.close).not.toHaveBeenCalled();
      expect(transports.get("renderer-root-frame")!.close).not.toHaveBeenCalled();
    });

    it("closes only the file of the root frame when the root frame sends it", () => {
      close(rootFrame);

      expect(transports.get("renderer-root-frame")!.close).toHaveBeenCalledTimes(1);
      expect(transports.get("renderer-cluster-some-cluster-frame")!.close).not.toHaveBeenCalled();
      expect(transports.get("renderer-cluster-some-other-cluster-frame")!.close).not.toHaveBeenCalled();
    });

    it("closes nothing when an unknown sender sends it", () => {
      close(unknownFrame);
      close();

      for (const transport of transports.values()) {
        expect(transport.close).not.toHaveBeenCalled();
      }

      expect(warn).not.toHaveBeenCalled();
    });

    it("opens the file again for a later line of the frame", () => {
      close(clusterFrame);
      send(entryWith("later line"), clusterFrame);

      expect(createTransport).toHaveBeenCalledTimes(4);
      expect(createTransport).toHaveBeenLastCalledWith("renderer-cluster-some-cluster-frame");
    });
  });

  describe("a refused entry", () => {
    it.each([
      ["not a plain object", "some line"],
      ["an unknown level", { ...entryWith("x"), level: "verbose" }],
      ["a message that is not a string", { ...entryWith("x"), message: 1 }],
      ["a line that is not a string", { ...entryWith("x"), internalMessage: null }],
    ])("with %s is not written, even from a known frame", (_, entry) => {
      send(entry, rootFrame);

      expect(createTransport).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("is not held for an unknown frame", () => {
      send("some line", unknownFrame);
      setClusterFrame("some-other-cluster", unknownFrame);

      expect(createTransport).not.toHaveBeenCalled();
    });

    it("is logged once for each sender, not once for each line", () => {
      for (let i = 0; i < 10; i++) {
        send({ level: "nope" }, rootFrame);
        send({ level: "nope" }, clusterFrame);
      }

      expect(warn.mock.calls).toEqual([
        [
          "[IPC-FILE-LOGGER]: refused a log line of the frame 1:1, because the level is not one of error, warn, info, debug or silly; further refusals of this frame are not logged",
        ],
        [
          "[IPC-FILE-LOGGER]: refused a log line of the frame 2:7, because the level is not one of error, warn, info, debug or silly; further refusals of this frame are not logged",
        ],
      ]);
    });

    it("does not stop the valid lines of the frame", () => {
      send({ level: "nope" }, rootFrame);
      send(entryWith("valid line"), rootFrame);

      expect(linesIn("renderer-root-frame")).toEqual(["valid line"]);
    });
  });

  it(`logs at most ${maxFrameWarnings} warnings, then one that says it stops`, () => {
    for (let frameId = 0; frameId < maxFrameWarnings + 50; frameId++) {
      send("some line", { processId: 6, frameId });
    }

    expect(warn).toHaveBeenCalledTimes(maxFrameWarnings + 1);
    expect(warn).toHaveBeenLastCalledWith(
      `[IPC-FILE-LOGGER]: logged ${maxFrameWarnings} warnings about the log lines of frames, and logs no more`,
    );
  });

  it("on quit, closes every file and drops the held lines without a warning", async () => {
    send(entryWith("some line"), rootFrame);
    send(entryWith("early line"), unknownFrame);

    await di.inject(stopIpcLoggingInjectable).run();
    vi.advanceTimersByTime(heldLinesTimeoutMs);

    expect(transports.get("renderer-root-frame")!.close).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});
