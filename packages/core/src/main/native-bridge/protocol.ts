/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The wire protocol between the native app and the sidecar. The description is
 * in `macos/contract/protocol.md`.
 */

export const protocolVersion = 1;

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type ErrorCode =
  | "bad-frame"
  | "unknown-frame"
  | "unsupported-version"
  | "channel-not-found"
  | "handler-failed"
  | "duplicate-id"
  | "unauthorized";

export interface ProtocolError {
  code: ErrorCode;
  message: string;
  details?: JsonValue;
}

export interface PipeHandshake {
  type: "sidecar-ready";
  protocolVersion: number;
  control: { host: "127.0.0.1"; port: number; token: string };
  proxy: { port: number; token: string; certificateSha256: string };
}

interface FrameBase<T extends string> {
  v: typeof protocolVersion;
  type: T;
}

export interface HelloFrame extends FrameBase<"hello"> {
  clientName: string;
  clientVersion: string;
  protocolVersion: number;
}

export interface ReadyFrame extends FrameBase<"ready"> {
  protocolVersion: number;
  sidecarVersion: string;
  capabilities: string[];
}

export interface RequestFrame extends FrameBase<"request"> {
  id: string;
  channel: string;
  payload: JsonValue;
}

export type ResponseFrame = FrameBase<"response"> & { id: string } & (
    | { ok: true; payload: JsonValue }
    | { ok: false; error: ProtocolError }
  );

export interface MessageFrame extends FrameBase<"message"> {
  channel: string;
  payload: JsonValue;
}

export interface SubscribeFrame extends FrameBase<"subscribe"> {
  id: string;
  channel: string;
}

export interface SubscribedFrame extends FrameBase<"subscribed"> {
  id: string;
}

export interface UnsubscribeFrame extends FrameBase<"unsubscribe"> {
  id: string;
}

export interface EventFrame extends FrameBase<"event"> {
  id: string;
  channel: string;
  payload: JsonValue;
}

export interface PingFrame extends FrameBase<"ping"> {
  nonce: string;
}

export interface PongFrame extends FrameBase<"pong"> {
  nonce: string;
}

export interface ErrorFrame extends FrameBase<"error"> {
  /** Set when the frame answers a failed `subscribe`. */
  id?: string;
  error: ProtocolError;
}

export type Frame =
  | HelloFrame
  | ReadyFrame
  | RequestFrame
  | ResponseFrame
  | MessageFrame
  | SubscribeFrame
  | SubscribedFrame
  | UnsubscribeFrame
  | EventFrame
  | PingFrame
  | PongFrame
  | ErrorFrame;

export const closeCodes = {
  normal: 1000,
  badFrame: 4400,
  unsupportedVersion: 4401,
  replaced: 4409,
  stopping: 4500,
} as const;

export const maxFrameBytes = 16 * 1024 * 1024;

export class FrameDecodeError extends Error {
  constructor(
    readonly code: "bad-frame" | "unknown-frame" | "unsupported-version",
    message: string,
  ) {
    super(message);
  }
}

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);

function str(frame: Obj, key: string): string {
  const value = frame[key];

  if (typeof value !== "string") {
    throw new FrameDecodeError("bad-frame", `Field "${key}" must be a string`);
  }

  return value;
}

function has(frame: Obj, key: string): void {
  if (!(key in frame)) {
    throw new FrameDecodeError("bad-frame", `Field "${key}" is missing`);
  }
}

function int(frame: Obj, key: string): number {
  const value = frame[key];

  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new FrameDecodeError("bad-frame", `Field "${key}" must be an integer`);
  }

  return value;
}

function port(frame: Obj, key: string): number {
  const value = int(frame, key);

  if (value < 1 || value > 65535) {
    throw new FrameDecodeError("bad-frame", `Field "${key}" must be a port from 1 to 65535`);
  }

  return value;
}

function decodeError(value: unknown): ProtocolError {
  if (!isObject(value)) {
    throw new FrameDecodeError("bad-frame", 'Field "error" must be an object');
  }

  str(value, "code");
  str(value, "message");

  return value as unknown as ProtocolError;
}

export function decodeFrame(text: string): Frame {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new FrameDecodeError("bad-frame", "Frame is not valid JSON");
  }

  if (!isObject(parsed)) {
    throw new FrameDecodeError("bad-frame", "Frame must be a JSON object");
  }

  if (parsed.v !== protocolVersion) {
    throw new FrameDecodeError("unsupported-version", `Frame version ${String(parsed.v)} is not supported`);
  }

  switch (str(parsed, "type")) {
    case "hello":
      str(parsed, "clientName");
      str(parsed, "clientVersion");
      int(parsed, "protocolVersion");
      break;
    case "ready":
      int(parsed, "protocolVersion");
      str(parsed, "sidecarVersion");
      if (!Array.isArray(parsed.capabilities) || !parsed.capabilities.every((item) => typeof item === "string")) {
        throw new FrameDecodeError("bad-frame", 'Field "capabilities" must be an array of strings');
      }
      break;
    case "request":
    case "event":
      str(parsed, "id");
      str(parsed, "channel");
      has(parsed, "payload");
      break;
    case "message":
      str(parsed, "channel");
      has(parsed, "payload");
      break;
    case "response":
      str(parsed, "id");
      if (parsed.ok === true) {
        has(parsed, "payload");
      } else if (parsed.ok === false) {
        decodeError(parsed.error);
      } else {
        throw new FrameDecodeError("bad-frame", 'Field "ok" must be a boolean');
      }
      break;
    case "subscribe":
      str(parsed, "id");
      str(parsed, "channel");
      break;
    case "subscribed":
    case "unsubscribe":
      str(parsed, "id");
      break;
    case "ping":
    case "pong":
      str(parsed, "nonce");
      break;
    case "error":
      if ("id" in parsed) {
        str(parsed, "id");
      }
      decodeError(parsed.error);
      break;
    default:
      throw new FrameDecodeError("unknown-frame", `Unknown frame type "${String(parsed.type)}"`);
  }

  return parsed as unknown as Frame;
}

export function encodeFrame(frame: Frame): string {
  return JSON.stringify(frame);
}

export function decodePipeHandshake(text: string): PipeHandshake {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new FrameDecodeError("bad-frame", "Handshake is not valid JSON");
  }

  if (!isObject(parsed) || parsed.type !== "sidecar-ready") {
    throw new FrameDecodeError("bad-frame", "Handshake must be a sidecar-ready object");
  }

  const control = parsed.control;
  const proxy = parsed.proxy;

  if (int(parsed, "protocolVersion") !== protocolVersion) {
    throw new FrameDecodeError("unsupported-version", "Handshake version is not supported");
  }

  if (!isObject(control) || control.host !== "127.0.0.1") {
    throw new FrameDecodeError("bad-frame", "Control host must be 127.0.0.1");
  }

  port(control, "port");

  if (!/^[A-Za-z0-9_-]{43,}$/.test(str(control, "token"))) {
    throw new FrameDecodeError("bad-frame", "Control token must be at least 43 base64url characters");
  }

  if (!isObject(proxy)) {
    throw new FrameDecodeError("bad-frame", 'Field "proxy" must be an object');
  }

  port(proxy, "port");
  str(proxy, "token");

  if (!/^[0-9a-f]{64}$/.test(str(proxy, "certificateSha256"))) {
    throw new FrameDecodeError("bad-frame", "certificateSha256 must be 64 hex characters");
  }

  return parsed as unknown as PipeHandshake;
}
