/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { beforeEach, describe, expect, it, vi } from "vitest";
import requestExtensionFileInjectable from "../../../../features/extensions/installer/renderer/request-extension-file.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import attemptInstallInjectable from "./attempt-install.injectable";
import installFromFileInjectable from "./install-from-file.injectable";

import type { Mock } from "vitest";

import type { InstallFromFile } from "./install-from-file.injectable";

const filePath = "/home/someone/my-extension-0.1.0.tgz";
const data = new Uint8Array([1, 2, 3]);
const digest = "a".repeat(64);

describe("installFromFile", () => {
  let installFromFile: InstallFromFile;
  let requestExtensionFileMock: Mock;
  let attemptInstallMock: Mock;
  let showErrorNotificationMock: Mock;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    requestExtensionFileMock = vi.fn();
    attemptInstallMock = vi.fn(async () => {});
    showErrorNotificationMock = vi.fn();

    di.override(requestExtensionFileInjectable, () => requestExtensionFileMock);
    di.override(attemptInstallInjectable, () => attemptInstallMock);
    di.override(showErrorNotificationInjectable, () => showErrorNotificationMock);

    installFromFile = di.inject(installFromFileInjectable);
  });

  it("asks main for the file, and installs the bytes main answers with", async () => {
    requestExtensionFileMock.mockResolvedValue({ callWasSuccessful: true, response: { data } });

    await installFromFile(filePath);

    expect(requestExtensionFileMock).toHaveBeenCalledWith(filePath);
    expect(attemptInstallMock).toHaveBeenCalledWith({
      fileName: "my-extension-0.1.0.tgz",
      data,
      source: { kind: "file", path: filePath },
      checksum: undefined,
    });
  });

  it("takes the checksum out of the sidecar main read beside the file", async () => {
    requestExtensionFileMock.mockResolvedValue({
      callWasSuccessful: true,
      response: { data, sidecar: { contents: `${digest}  my-extension-0.1.0.tgz\n` } },
    });

    await installFromFile(filePath);

    expect(attemptInstallMock).toHaveBeenCalledWith(
      expect.objectContaining({ checksum: { kind: "sha256", value: digest } }),
    );
  });

  it.each([
    ["a sidecar about another file", { contents: `${digest}  some-other.tgz\n` }],
    ["a sidecar main could not read", { error: "EACCES: permission denied" }],
  ])("installs without a checksum given %s", async (_name, sidecar) => {
    requestExtensionFileMock.mockResolvedValue({ callWasSuccessful: true, response: { data, sidecar } });

    await installFromFile(filePath);

    expect(attemptInstallMock).toHaveBeenCalledWith(expect.objectContaining({ checksum: undefined }));
  });

  it("shows the error main reports, and installs nothing", async () => {
    requestExtensionFileMock.mockResolvedValue({
      callWasSuccessful: false,
      error: `ENOENT: no such file or directory, open '${filePath}'`,
    });

    await installFromFile(filePath);

    expect(showErrorNotificationMock).toHaveBeenCalledWith(
      `Error while reading "${filePath}": ENOENT: no such file or directory, open '${filePath}'`,
    );
    expect(attemptInstallMock).not.toHaveBeenCalled();
  });
});
