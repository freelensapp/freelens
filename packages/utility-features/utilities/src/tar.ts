/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
// Helper for working with tarball files (.tar, .tgz)
// Docs: https://github.com/npm/node-tar
import { list } from "tar";

import type { JsonValue } from "@freelensapp/type-fest";

export type ReadFileFromTarOpts<ParseJson extends boolean> = {
  tarPath: string;
  filePath: string;
} & (ParseJson extends true
  ? {
      parseJson: true;
    }
  : {
      parseJson?: false;
    });

export function readFileFromTar(opts: ReadFileFromTarOpts<false>): Promise<Buffer>;
export function readFileFromTar(opts: ReadFileFromTarOpts<true>): Promise<JsonValue>;

export async function readFileFromTar<ParseJson extends boolean>({
  tarPath,
  filePath,
  parseJson = false,
}: ReadFileFromTarOpts<ParseJson>): Promise<JsonValue | Buffer> {
  let bytes: Uint8Array | undefined;

  await list({
    file: tarPath,
    filter: (entryPath) => path.normalize(entryPath) === filePath,
    onEntry: async (entry) => {
      try {
        bytes = await entry.bytes();
      } catch (error) {
        throw new Error(`reading file has failed ${entry.path}: ${error}`);
      }
    },
  });

  if (!bytes) {
    throw new Error("Not found");
  }

  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  return parseJson ? JSON.parse(data.toString("utf8")) : data;
}

export async function listTarEntries(filePath: string): Promise<string[]> {
  const entries: string[] = [];

  await list({
    file: filePath,
    onEntry: (entry) => {
      entries.push(path.normalize(entry.path));
    },
  });

  return entries;
}
