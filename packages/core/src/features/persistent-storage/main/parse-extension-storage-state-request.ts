/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { extensionPersistentStorageReadOptionKeys } from "../common/extension-storage";

import type { Result } from "@freelensapp/utilities";

import type { ExtensionPersistentStorageReadOptions } from "../common/extension-storage";
import type { ExtensionStoreFile } from "./read-extension-store-file.injectable";

export interface ParsedExtensionStorageStateRequest extends ExtensionStoreFile {
  readonly extensionName: string;
}

type OptionCheck = (value: unknown) => boolean;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A name of a file or a part of one, with nothing that leaves the directory.
 */
const isPlainName = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value !== "." && value !== ".." && !/[/\\\0]/.test(value);

const isOptional =
  (check: OptionCheck): OptionCheck =>
  (value) =>
    value === undefined || check(value);

const optionChecks: Record<keyof ExtensionPersistentStorageReadOptions, OptionCheck> = {
  defaults: isOptional(isObject),
  schema: isOptional(isObject),
  projectVersion: isOptional((value) => typeof value === "string"),
  fileExtension: isOptional(isPlainName),
  projectSuffix: isOptional((value) => typeof value === "string"),
  configFileMode: isOptional((value) => typeof value === "number" || typeof value === "string"),
  accessPropertiesByDotNotation: isOptional((value) => typeof value === "boolean"),
  clearInvalidConfig: isOptional((value) => typeof value === "boolean"),
  encryptionKey: isOptional((value) => typeof value === "string" || ArrayBuffer.isView(value)),
  encryptionAlgorithm: isOptional((value) => typeof value === "string"),
};

const requestKeys = new Set(["extensionName", "configName", "cwd", "options"]);
const optionKeys = new Set<string>(extensionPersistentStorageReadOptionKeys);

const refuse = (error: string): Result<ParsedExtensionStorageStateRequest, string> => ({
  callWasSuccessful: false,
  error,
});

/**
 * Checks the shape of what a frame asks for, before main touches the file
 * system, and resolves the path of the file the way `conf` does.
 *
 * The directory may be any directory, as `cwd` of a store may be, but it is an
 * absolute path. The name of the file is `configName` and the extension, both
 * plain names, so the file is always directly in the directory.
 */
export const parseExtensionStorageStateRequest = (
  request: unknown,
): Result<ParsedExtensionStorageStateRequest, string> => {
  if (!isObject(request)) {
    return refuse("The request must be an object");
  }

  const unknownKey = Object.keys(request).find((key) => !requestKeys.has(key));

  if (unknownKey !== undefined) {
    return refuse(`The request has an unknown field "${unknownKey}"`);
  }

  const { extensionName, configName, cwd, options } = request;

  if (typeof extensionName !== "string") {
    return refuse("The name of the extension must be a string");
  }

  if (!isPlainName(configName)) {
    return refuse("configName must be a plain file name: not empty, not . or .., and without a separator or NUL");
  }

  if (typeof cwd !== "string" || cwd.includes("\0") || !path.isAbsolute(cwd)) {
    return refuse("cwd must be an absolute path");
  }

  if (!isObject(options)) {
    return refuse("The options must be an object");
  }

  for (const [key, value] of Object.entries(options)) {
    if (!optionKeys.has(key)) {
      return refuse(`The options have an unknown field "${key}"`);
    }

    if (!optionChecks[key as keyof ExtensionPersistentStorageReadOptions](value)) {
      return refuse(`The option "${key}" has a value of the wrong type`);
    }
  }

  // conf drops the leading dots of the extension.
  const extension = ((options.fileExtension as string | undefined) ?? "json").replace(/^\.+/, "");

  if (extension === "") {
    return refuse("fileExtension must name an extension");
  }

  const directory = path.resolve(cwd);
  const filePath = path.resolve(directory, `${configName}.${extension}`);

  if (path.dirname(filePath) !== directory) {
    return refuse("The file must be directly in cwd");
  }

  return {
    callWasSuccessful: true,
    response: {
      extensionName,
      configName,
      filePath,
      options: options as ExtensionPersistentStorageReadOptions,
    },
  };
};
