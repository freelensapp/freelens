/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseExtensionStorageStateRequest } from "./parse-extension-storage-state-request";

const cwd = path.resolve("/some-directory/extension-store/some-extension");

const validRequest = {
  extensionName: "some-extension",
  configName: "some-store",
  cwd,
  options: {},
};

const parse = (request: unknown) => parseExtensionStorageStateRequest(request);

describe("the shape of a request for the state of an extension store", () => {
  it("accepts a request with no options, and resolves the file as configName.json directly in cwd", () => {
    expect(parse(validRequest)).toEqual({
      callWasSuccessful: true,
      response: {
        extensionName: "some-extension",
        configName: "some-store",
        filePath: path.join(cwd, "some-store.json"),
        options: {},
      },
    });
  });

  it("accepts every option of the right type", () => {
    const options = {
      defaults: { some: "value" },
      schema: { some: { type: "string" } },
      projectVersion: "1.2.3",
      fileExtension: "yaml",
      projectSuffix: "some-suffix",
      configFileMode: 0o600,
      accessPropertiesByDotNotation: false,
      clearInvalidConfig: true,
      encryptionKey: new Uint8Array([1, 2, 3]),
      encryptionAlgorithm: "aes-256-gcm",
    };

    expect(parse({ ...validRequest, options })).toMatchObject({
      callWasSuccessful: true,
      response: { filePath: path.join(cwd, "some-store.yaml"), options },
    });
  });

  it("drops the leading dots of the extension, as conf does", () => {
    expect(parse({ ...validRequest, options: { fileExtension: ".json" } })).toMatchObject({
      callWasSuccessful: true,
      response: { filePath: path.join(cwd, "some-store.json") },
    });
  });

  it("accepts a cwd outside the directory for user data", () => {
    const otherCwd = path.resolve("/somewhere/else");

    expect(parse({ ...validRequest, cwd: otherCwd })).toMatchObject({
      callWasSuccessful: true,
      response: { filePath: path.join(otherCwd, "some-store.json") },
    });
  });

  it.each([
    ["not an object", "some-string"],
    ["null", null],
    ["an array", [validRequest]],
    ["an unknown field", { ...validRequest, path: "/etc/passwd" }],
    ["a name of the extension that is not a string", { ...validRequest, extensionName: 42 }],
    ["no configName", { ...validRequest, configName: undefined }],
    ["an empty configName", { ...validRequest, configName: "" }],
    ["configName .", { ...validRequest, configName: "." }],
    ["configName ..", { ...validRequest, configName: ".." }],
    ["a configName with /", { ...validRequest, configName: "nested/some-store" }],
    ["a configName with \\", { ...validRequest, configName: "nested\\some-store" }],
    ["a configName with NUL", { ...validRequest, configName: "some\0store" }],
    ["a configName that is not a string", { ...validRequest, configName: 42 }],
    ["a relative cwd", { ...validRequest, cwd: "relative/directory" }],
    ["a cwd with NUL", { ...validRequest, cwd: `${cwd}\0` }],
    ["a cwd that is not a string", { ...validRequest, cwd: 42 }],
    ["options that are not an object", { ...validRequest, options: "some-options" }],
    ["no options", { ...validRequest, options: undefined }],
    ["an unknown option", { ...validRequest, options: { migrations: {} } }],
    ["an empty fileExtension", { ...validRequest, options: { fileExtension: "" } }],
    ["fileExtension .", { ...validRequest, options: { fileExtension: "." } }],
    ["fileExtension ..", { ...validRequest, options: { fileExtension: ".." } }],
    ["a fileExtension of dots only", { ...validRequest, options: { fileExtension: "..." } }],
    ["a fileExtension with /", { ...validRequest, options: { fileExtension: "json/../../x" } }],
    ["a fileExtension with \\", { ...validRequest, options: { fileExtension: "json\\x" } }],
    ["a fileExtension with NUL", { ...validRequest, options: { fileExtension: "json\0" } }],
    ["defaults that are an array", { ...validRequest, options: { defaults: [] } }],
    ["defaults that are null", { ...validRequest, options: { defaults: null } }],
    ["a schema that is a string", { ...validRequest, options: { schema: "some-schema" } }],
    ["a projectVersion that is a number", { ...validRequest, options: { projectVersion: 1 } }],
    ["a configFileMode that is a boolean", { ...validRequest, options: { configFileMode: true } }],
    ["a clearInvalidConfig that is a string", { ...validRequest, options: { clearInvalidConfig: "yes" } }],
    ["an encryptionKey that is a number", { ...validRequest, options: { encryptionKey: 42 } }],
  ])("refuses %s", (_, request) => {
    expect(parse(request)).toMatchObject({ callWasSuccessful: false, error: expect.any(String) });
  });
});
