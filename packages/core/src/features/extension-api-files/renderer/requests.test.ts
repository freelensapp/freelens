/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";
import { readFolderFilesChannel, uploadFilesChannel } from "../common/channels";
import { readFolderFilesInjectionToken } from "../common/read-folder-files";
import requestUploadFilesInjectable from "./request-upload-files.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

describe("the renderer side of the files of the extension API", () => {
  let di: DiContainer;
  let requestFromChannel: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    di = getDiForUnitTesting();
    requestFromChannel = vi.fn();
    di.override(requestFromChannelInjectionToken, () => requestFromChannel as never);
  });

  describe("reading the files of a folder", () => {
    it("asks main, and answers with the files main read", async () => {
      requestFromChannel.mockResolvedValue({ callWasSuccessful: true, response: [["a.yaml", "kind: A\n"]] });

      expect(await di.inject(readFolderFilesInjectionToken)("/some-folder")).toEqual([["a.yaml", "kind: A\n"]]);
      expect(requestFromChannel).toHaveBeenCalledWith(readFolderFilesChannel, "/some-folder");
    });

    it("rejects with the message of main", async () => {
      requestFromChannel.mockResolvedValue({ callWasSuccessful: false, error: "some-folder is not an absolute path" });

      await expect(di.inject(readFolderFilesInjectionToken)("some-folder")).rejects.toThrow(
        "some-folder is not an absolute path",
      );
    });
  });

  describe("uploading files", () => {
    const request = { directory: "/some-directory", files: [{ name: "a.txt", data: new Uint8Array([97]) }] };

    it("asks main, and answers with the paths main wrote", async () => {
      requestFromChannel.mockResolvedValue({ callWasSuccessful: true, response: ["/some-directory/a.txt"] });

      expect(await di.inject(requestUploadFilesInjectable)(request)).toEqual(["/some-directory/a.txt"]);
      expect(requestFromChannel).toHaveBeenCalledWith(uploadFilesChannel, request);
    });

    it("rejects with the message of main", async () => {
      requestFromChannel.mockResolvedValue({ callWasSuccessful: false, error: "/some-directory is not a directory" });

      await expect(di.inject(requestUploadFilesInjectable)(request)).rejects.toThrow(
        "/some-directory is not a directory",
      );
    });
  });
});
