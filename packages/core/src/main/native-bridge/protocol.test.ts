/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeFrame, decodePipeHandshake, encodeFrame, FrameDecodeError } from "./protocol";

const fixtureDirectory = join(__dirname, "../../../../../macos/contract/fixtures");
const read = (name: string) => readFileSync(join(fixtureDirectory, name), "utf8");

const frameFixtures = readdirSync(fixtureDirectory).filter(
  (name) => name.endsWith(".json") && name !== "handshake-pipe.json",
);

describe("native bridge protocol fixtures", () => {
  it.each(frameFixtures)("decodes %s and encodes it back unchanged", (name) => {
    const frame = decodeFrame(read(name));

    expect(JSON.parse(encodeFrame(frame))).toEqual(JSON.parse(read(name)));
  });

  it("covers every frame type", () => {
    const types = new Set(frameFixtures.map((name) => decodeFrame(read(name)).type));

    expect([...types].sort()).toEqual(
      [
        "error",
        "event",
        "hello",
        "message",
        "ping",
        "pong",
        "ready",
        "request",
        "response",
        "subscribe",
        "subscribed",
        "unsubscribe",
      ].sort(),
    );
  });

  it("rejects an error frame with a non-string id", () => {
    expect(() => decodeFrame('{"v":1,"type":"error","id":1,"error":{"code":"bad-frame","message":"x"}}')).toThrow(
      FrameDecodeError,
    );
  });

  it("decodes the pipe handshake", () => {
    expect(decodePipeHandshake(read("handshake-pipe.json")).control.host).toBe("127.0.0.1");
  });
});

describe("native bridge protocol errors", () => {
  it.each([
    ["not json", "{", "bad-frame"],
    ["array", "[]", "bad-frame"],
    ["wrong version", '{"v":2,"type":"ping","nonce":"a"}', "unsupported-version"],
    ["unknown type", '{"v":1,"type":"nope"}', "unknown-frame"],
    ["missing id", '{"v":1,"type":"request","channel":"a","payload":1}', "bad-frame"],
    ["missing payload", '{"v":1,"type":"request","id":"1","channel":"a"}', "bad-frame"],
    ["failed response without error", '{"v":1,"type":"response","id":"1","ok":false}', "bad-frame"],
  ])("rejects %s", (_name, text, code) => {
    expect(() => decodeFrame(text)).toThrow(expect.objectContaining({ code }));
    expect(() => decodeFrame(text)).toThrow(FrameDecodeError);
  });

  it.each([
    ["a short control token", (h: any) => (h.control.token = "dGVzdC1jb250cm9sLXRva2Vu")],
    ["an empty control token", (h: any) => (h.control.token = "")],
    ["port 0", (h: any) => (h.control.port = 0)],
    ["a negative port", (h: any) => (h.proxy.port = -1)],
    ["a port above 65535", (h: any) => (h.proxy.port = 65536)],
  ])("rejects a handshake with %s", (_name, change) => {
    const handshake = JSON.parse(read("handshake-pipe.json"));

    change(handshake);

    expect(() => decodePipeHandshake(JSON.stringify(handshake))).toThrow(FrameDecodeError);
  });

  it("rejects a handshake with a non-loopback host", () => {
    const handshake = JSON.parse(read("handshake-pipe.json"));

    handshake.control.host = "0.0.0.0";

    expect(() => decodePipeHandshake(JSON.stringify(handshake))).toThrow(FrameDecodeError);
  });
});
