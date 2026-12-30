/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import requestUploadFilesInjectable from "../../../features/extension-api-files/renderer/request-upload-files.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { FilePicker } from "./file-picker";

import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";

import type { RequestUploadFiles } from "../../../features/extension-api-files/renderer/request-upload-files.injectable";
import type { DiRender } from "../test-utils/renderFor";

describe("<FilePicker />", () => {
  let render: DiRender;
  let requestUploadFiles: Mock<RequestUploadFiles>;
  let handler: Mock<(value: unknown) => void>;

  const pick = async (result: RenderResult, files: File[]) => {
    const input = result.container.querySelector("input[type=file]") as HTMLInputElement;

    await act(async () => {
      fireEvent.change(input, { target: { files } });
    });
  };

  beforeEach(() => {
    const di = getDiForUnitTesting();

    requestUploadFiles = vi.fn();
    handler = vi.fn();
    di.override(requestUploadFilesInjectable, () => requestUploadFiles);
    render = renderFor(di);
  });

  describe("with uploadDir", () => {
    it("asks main to write the picked files there, and gives the handler the paths main answers with", async () => {
      requestUploadFiles.mockResolvedValue(["/some-directory/b.txt", "/some-directory/a.txt"]);

      const result = render(<FilePicker label="Pick" multiple uploadDir="/some-directory" handler={handler} />);

      await pick(result, [new File(["bee"], "b.txt"), new File(["ay"], "a.txt")]);

      expect(requestUploadFiles).toHaveBeenCalledWith({
        directory: "/some-directory",
        files: [
          { name: "b.txt", data: expect.anything() },
          { name: "a.txt", data: expect.anything() },
        ],
      });

      const [{ files }] = requestUploadFiles.mock.calls[0];

      expect(files.map(({ data }) => new TextDecoder().decode(data))).toEqual(["bee", "ay"]);
      expect(handler).toHaveBeenCalledWith(["/some-directory/b.txt", "/some-directory/a.txt"]);
    });

    it("does not call the handler when main refuses", async () => {
      requestUploadFiles.mockRejectedValue(new Error("/some-directory is not a directory"));

      const result = render(<FilePicker label="Pick" uploadDir="/some-directory" handler={handler} />);

      await pick(result, [new File(["ay"], "a.txt")]);

      expect(handler).not.toHaveBeenCalled();
      expect(result.container.querySelector(".Icon")).not.toBeNull();
    });
  });

  describe("without uploadDir", () => {
    it("gives the handler the picked files, and asks main for nothing", async () => {
      const file = new File(["ay"], "a.txt");
      const result = render(<FilePicker label="Pick" handler={handler} />);

      await pick(result, [file]);

      expect(handler).toHaveBeenCalledWith([file]);
      expect(requestUploadFiles).not.toHaveBeenCalled();
    });
  });
});
