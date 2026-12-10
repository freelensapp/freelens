/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getSyncRequestChannel } from "@freelensapp/messaging";
import { getInjectionToken } from "@ogre-tools/injectable";

import type { Result } from "@freelensapp/utilities";

import type { PersistentStorage, PersistentStorageParams } from "./create.injectable";

/**
 * The storage of `Common.Store.ExtensionStore`. Its file is where the store
 * says, `cwd`, rather than in the directory for user data.
 *
 * In main, `conf` reads and writes the file. In a frame, the state comes from
 * main before {@link PersistentStorage.loadAndStartSyncing} returns, and the
 * frame opens no file.
 */
export interface ExtensionPersistentStorageParams<T extends object> extends PersistentStorageParams<T> {
  readonly cwd: string;

  /**
   * The name of the extension the store belongs to, for the log of main.
   */
  readonly extensionName: string;
}

export type CreateExtensionPersistentStorage = <T extends object>(
  params: ExtensionPersistentStorageParams<T>,
) => PersistentStorage;

export const createExtensionPersistentStorageInjectionToken = getInjectionToken<CreateExtensionPersistentStorage>({
  id: "create-extension-persistent-storage-token",
});

/**
 * The options of `conf` a frame sends with its request: those that survive
 * structured cloning, and that main needs to read the file as the store would.
 * The options that are functions apply in main only.
 */
export interface ExtensionPersistentStorageReadOptions {
  readonly defaults?: object;
  readonly schema?: object;
  readonly projectVersion?: string;
  readonly fileExtension?: string;
  readonly projectSuffix?: string;
  readonly configFileMode?: number | string;
  readonly accessPropertiesByDotNotation?: boolean;
  readonly clearInvalidConfig?: boolean;
  readonly encryptionKey?: string | Uint8Array;
  readonly encryptionAlgorithm?: string;
}

export const extensionPersistentStorageReadOptionKeys = [
  "defaults",
  "schema",
  "projectVersion",
  "fileExtension",
  "projectSuffix",
  "configFileMode",
  "accessPropertiesByDotNotation",
  "clearInvalidConfig",
  "encryptionKey",
  "encryptionAlgorithm",
] as const satisfies readonly (keyof ExtensionPersistentStorageReadOptions)[];

export interface ExtensionPersistentStorageStateRequest {
  readonly extensionName: string;
  readonly configName: string;

  /**
   * The directory of the file, as `cwd()` of the store computes it in the
   * frame: an absolute path.
   */
  readonly cwd: string;
  readonly options: ExtensionPersistentStorageReadOptions;
}

export interface ExtensionPersistentStorageState {
  /**
   * The resolved path of the file, which names the sync channels of the store.
   */
  readonly path: string;
  readonly state: object;
}

/**
 * The state of an extension store, as main has it: the `toJSON()` of main's
 * store on the same file, or the file read without writing it when main has no
 * store on it yet. Synchronous, so that a frame applies it before
 * `loadExtension()` returns.
 */
export const extensionPersistentStorageStateChannel = getSyncRequestChannel<
  ExtensionPersistentStorageStateRequest,
  Result<ExtensionPersistentStorageState, string>
>("extension-persistent-storage-state");
