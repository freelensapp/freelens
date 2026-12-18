/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import fs from "node:fs";
import path from "node:path";

import type { Options } from "conf";

type StoreOptions = Options<Record<string, unknown>>;
type Deserialize = NonNullable<StoreOptions["deserialize"]>;

export interface RecoverCorruptedConfigFileParams {
  readonly cwd: string;
  readonly configName: string;
  readonly fileExtension?: string;
  readonly encryptionKey?: StoreOptions["encryptionKey"];
  readonly deserialize?: StoreOptions["deserialize"];
}

export interface RecoveredCorruptedConfigFile {
  readonly filePath: string;
  readonly backupPath: string;
}

const defaultDeserialize: Deserialize = (value) => JSON.parse(value.replace(/^\uFEFF/, ""));

const resolveConfigFilePath = (cwd: string, configName: string, fileExtension: string | undefined) => {
  const extensionOption = fileExtension ?? "json";
  const extension = typeof extensionOption === "string" ? extensionOption.replace(/^\.+/, "") : "";
  const extensionWithDot = extension === "" ? "" : `.${extension}`;
  const name = `${configName}${extensionWithDot}`;

  if (name.includes("\0")) {
    return undefined;
  }

  const resolvedCwd = path.resolve(cwd);
  const filePath = path.resolve(resolvedCwd, name);
  const relative = path.relative(resolvedCwd, filePath);

  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return undefined;
  }

  return filePath;
};

const backupPathFor = (filePath: string) => {
  const timestamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");

  for (let index = 0; ; index++) {
    const suffix = index === 0 ? "" : `-${index}`;
    const backupPath = `${filePath}.broken-${timestamp}${suffix}`;

    if (!fs.existsSync(backupPath)) {
      return backupPath;
    }
  }
};

/**
 * Moves an unencrypted store file aside when its own deserializer cannot read
 * it, so that `conf` starts the store from its defaults. Returns the paths for
 * logging. Files that are missing, unreadable, encrypted, or invalid for any
 * other reason are left for `conf` to handle as before.
 */
export const recoverCorruptedConfigFile = ({
  cwd,
  configName,
  fileExtension,
  encryptionKey,
  deserialize = defaultDeserialize,
}: RecoverCorruptedConfigFileParams): RecoveredCorruptedConfigFile | undefined => {
  if (encryptionKey !== undefined) {
    return undefined;
  }

  const filePath = resolveConfigFilePath(cwd, configName, fileExtension);

  if (!filePath) {
    return undefined;
  }

  let contents: string;

  try {
    contents = fs.readFileSync(filePath, "utf-8");
  } catch {
    return undefined;
  }

  try {
    deserialize(contents);
    return undefined;
  } catch (error) {
    if ((error as Error | undefined)?.name !== "SyntaxError") {
      return undefined;
    }
  }

  const backupPath = backupPathFor(filePath);

  fs.renameSync(filePath, backupPath);

  return { filePath, backupPath };
};
