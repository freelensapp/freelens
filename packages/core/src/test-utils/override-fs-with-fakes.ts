/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { createFsFromVolume, Volume } from "memfs";
import { runInAction } from "mobx";
import fsInjectable from "../main/fs/fs.injectable";
import readJsonSyncInjectable from "../main/fs/read-json-sync.injectable";
import writeJsonSyncInjectable from "../main/fs/write-json-sync.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type {
  ensureDirSync as ensureDirSyncImpl,
  readJsonSync as readJsonSyncImpl,
  writeJsonSync as writeJsonSyncImpl,
} from "fs-extra";

export interface FakeJsonFiles {
  readJsonSync: typeof readJsonSyncImpl;
  writeJsonSync: typeof writeJsonSyncImpl;
}

/**
 * The JSON files of the in-memory disk, for the fake of `conf` in
 * `get-configuration-file-model.global-override-for-injectable.ts`.
 *
 * `conf` reads and writes the disk itself, in main, and in the renderer for
 * the stores of extensions (`Common.Store.ExtensionStore`): the core stores of
 * a frame get their state from main and open no file. So the fake needs the
 * disk in both containers. The renderer has no `fs`, so the fake reads the
 * disk through this instead. In main it goes through `fs`, so that a test that
 * overrides `readJsonSync` or `writeJsonSync` there overrides it for the fake
 * of `conf` too.
 */
export const fakeJsonFilesInjectable = getInjectable({
  id: "fake-json-files-for-unit-testing",
  instantiate: (): FakeJsonFiles => {
    throw new Error("The fake JSON files are set up by getOverrideFsWithFakes()");
  },
});

/**
 * Creates one in-memory disk. `overrideInMain` puts it behind `fs` of a main
 * container, and `overrideInRenderer` behind the fake of `conf` of a renderer
 * container, which only the stores of extensions use there, so that the
 * containers of a test that are set up with the same disk see the same files.
 */
export const getOverrideFsWithFakes = () => {
  const root = createFsFromVolume(Volume.fromJSON({}));

  const readJsonSync = ((file: string, opts) => {
    const options =
      typeof opts === "string"
        ? {
            encoding: opts,
          }
        : opts;
    const value = root.readFileSync(file, options as any) as string;

    return JSON.parse(value, options?.reviver);
  }) as typeof readJsonSyncImpl;
  const writeJsonSync = ((file: string, object, opts) => {
    const options =
      typeof opts === "string"
        ? {
            encoding: opts,
          }
        : opts;

    root.writeFileSync(file, JSON.stringify(object, options?.replacer, options?.spaces), options as any);
  }) as typeof writeJsonSyncImpl;
  const ensureDirSync = ((path, opts) => {
    const mode = typeof opts === "number" ? opts : opts?.mode;

    root.mkdirSync(path, { mode, recursive: true });
  }) as typeof ensureDirSyncImpl;

  const registerFakeJsonFiles = (di: DiContainer) => {
    if (!di.hasRegistrations(fakeJsonFilesInjectable)) {
      runInAction(() => di.register(fakeJsonFilesInjectable));
    }
  };

  const overrideInRenderer = (di: DiContainer) => {
    registerFakeJsonFiles(di);
    di.override(fakeJsonFilesInjectable, () => ({ readJsonSync, writeJsonSync }));
  };

  const overrideInMain = (di: DiContainer) => {
    registerFakeJsonFiles(di);
    di.override(fakeJsonFilesInjectable, (di) => ({
      readJsonSync: di.inject(readJsonSyncInjectable),
      writeJsonSync: di.inject(writeJsonSyncInjectable),
    }));

    di.override(fsInjectable, () => ({
      pathExists: async (path) => root.existsSync(path),
      pathExistsSync: root.existsSync,
      readFile: root.promises.readFile as any,
      readFileSync: root.readFileSync as any,
      readJson: async (file, opts) => readJsonSync(file, opts),
      readJsonSync,
      writeFile: root.promises.writeFile as any,
      writeFileSync: root.writeFileSync as any,
      writeJson: async (file, obj, opts) => writeJsonSync(file, obj, opts as any),
      writeJsonSync,
      readdir: root.promises.readdir as any,
      lstat: root.promises.lstat as any,
      rm: root.promises.rm,
      access: root.promises.access,
      copy: async (src, dest) => {
        throw new Error(`Tried to copy '${src}' to '${dest}'. Copying is not yet supported`);
      },
      ensureDir: async (path, opts) => ensureDirSync(path, opts),
      ensureDirSync,
      createReadStream: root.createReadStream as any,
      stat: root.promises.stat as any,
      unlink: root.promises.unlink,
      rename: root.promises.rename,
      realpath: root.promises.realpath as any,
      chmod: root.promises.chmod as any,
    }));
  };

  return {
    overrideInMain,
    overrideInRenderer,
  };
};
