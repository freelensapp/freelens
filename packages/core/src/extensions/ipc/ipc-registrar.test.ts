/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IpcPrefix, IpcRegistrar } from "./ipc-registrar";

import type { LensExtension } from "../lens-extension";

const broadcastMessageMock = vi.hoisted(() => vi.fn());

vi.mock("../../common/ipc", () => ({
  broadcastMessage: broadcastMessageMock,
}));

class TestIpcRegistrar extends IpcRegistrar {}

const nodeSha256Hex = (data: string) => createHash("sha256").update(data).digest("hex");

// The main part and every frame of an extension compute the prefix on their
// own, and extensions may have built the channel name themselves, so it has to
// stay what `node:crypto` gave before.
describe("IpcRegistrar", () => {
  beforeEach(() => {
    broadcastMessageMock.mockReset();
  });

  afterEach(() => {
    TestIpcRegistrar.resetInstance();
  });

  describe.each([
    ["an ASCII id", "@freelensapp/some-extension"],
    ["a non-ASCII id", "@zażółć/gęślą-jaźń-😀"],
  ])("for %s", (_, id) => {
    let registrar: TestIpcRegistrar;

    beforeEach(() => {
      registrar = TestIpcRegistrar.createInstance({ id } as LensExtension);
    });

    it("computes the prefix as the SHA-256 hex digest of the id from node:crypto", () => {
      expect(registrar[IpcPrefix]).toBe(nodeSha256Hex(id));
    });

    it("broadcasts on extensions@<prefix>:<channel>", () => {
      registrar.broadcast("some-channel", "some-arg");

      expect(broadcastMessageMock).toHaveBeenCalledWith(`extensions@${nodeSha256Hex(id)}:some-channel`, "some-arg");
    });
  });
});
