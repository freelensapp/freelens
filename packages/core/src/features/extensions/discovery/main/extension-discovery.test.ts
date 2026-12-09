/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import ensureDirInjectable from "../../../../common/fs/ensure-dir.injectable";
import fsInjectable from "../../../../common/fs/fs.injectable";
import pathExistsInjectable from "../../../../common/fs/path-exists.injectable";
import pathExistsSyncInjectable from "../../../../common/fs/path-exists-sync.injectable";
import readDirectoryInjectable from "../../../../common/fs/read-directory.injectable";
import readJsonFileInjectable from "../../../../common/fs/read-json-file.injectable";
import readJsonSyncInjectable from "../../../../common/fs/read-json-sync.injectable";
import removePathInjectable from "../../../../common/fs/remove.injectable";
import writeJsonSyncInjectable from "../../../../common/fs/write-json-sync.injectable";
import extensionApiVersionInjectable from "../../../../common/vars/extension-api-version.injectable";
import watchInjectable from "../../../../main/fs/watch/watch.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import extensionCredentialsStoreInjectable from "../../../extension-credentials/main/extension-credentials-store.injectable";
import installedExtensionsStateInjectable from "../../installer/common/installed-extensions-state.injectable";
import extensionDiscoveryInjectable from "./extension-discovery.injectable";
import type { Dirent } from "node:fs";

import type { Mock } from "vitest";

import type { ExtensionCredentialsStore } from "../../../extension-credentials/main/extension-credentials-store";
import type { InstalledExtensionEntry } from "../../installer/common/installed-extensions";
import type { ExtensionDiscovery } from "./extension-discovery";

const extensionsRoot = "/some-directory-for-user-data/extensions";

const directoryEntry = (name: string) =>
  ({
    name,
    isDirectory: () => true,
    isSymbolicLink: () => false,
  }) as Dirent;

const manifestOf = (name: string, version: string) => ({
  name,
  version,
  engines: {
    freelens: "0.1.0",
  },
});

describe("ExtensionDiscovery", () => {
  let extensionDiscovery: ExtensionDiscovery;
  let installedExtensions: Map<string, InstalledExtensionEntry>;
  let readDirectoryMock: Mock;
  let readJsonFileMock: Mock;
  let pathExistsMock: Mock;
  let removePathMock: Mock;
  let credentialsFileExists: (name: string) => Promise<boolean>;
  let storeCredentialsFile: (name: string) => Promise<void>;
  let di: ReturnType<typeof getDiForUnitTesting>;

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-directory-for-user-data");
    di.override(extensionApiVersionInjectable, () => "0.1.0");
    di.override(pathExistsSyncInjectable, () => () => {
      throw new Error("tried call pathExistsSync without override");
    });
    di.override(readJsonSyncInjectable, () => () => {
      throw new Error("tried call readJsonSync without override");
    });
    di.override(writeJsonSyncInjectable, () => () => {
      throw new Error("tried call writeJsonSync without override");
    });

    readDirectoryMock = vi.fn(() => Promise.resolve([]));
    di.override(readDirectoryInjectable, () => readDirectoryMock);

    readJsonFileMock = vi.fn();
    di.override(readJsonFileInjectable, () => readJsonFileMock);

    // Nothing is a directory-with-a-manifest unless a test says so, so the
    // managed builds below a name are what discovery looks at.
    pathExistsMock = vi.fn(() => Promise.resolve(false));
    di.override(pathExistsInjectable, () => pathExistsMock);

    removePathMock = vi.fn(() => Promise.resolve());
    di.override(removePathInjectable, () => removePathMock);

    di.override(ensureDirInjectable, () => async () => {});
    di.override(watchInjectable, () => () => {
      throw new Error("tried to watch without override");
    });

    installedExtensions = di.inject(installedExtensionsStateInjectable);
    extensionDiscovery = di.inject(extensionDiscoveryInjectable);

    // The real store, on the fake file system: removing needs no secret store.
    const fs = di.inject(fsInjectable);
    const credentialsDirectory = "/some-directory-for-user-data/extension-credentials";

    credentialsFileExists = (name) => fs.pathExists(`${credentialsDirectory}/${name}.json`);
    storeCredentialsFile = async (name) => {
      await fs.ensureDir(credentialsDirectory);
      await fs.writeFile(`${credentialsDirectory}/${name}.json`, '{"version":1,"credentials":{}}');
    };
  });

  it("discovers a managed build below the extensions root", async () => {
    readDirectoryMock.mockImplementation(async (directory: string) => {
      if (directory === extensionsRoot) {
        return [directoryEntry("my-extension")];
      }

      if (directory === `${extensionsRoot}/my-extension`) {
        return [directoryEntry("1.0.0-0f1e2d3c")];
      }

      return [];
    });
    readJsonFileMock.mockImplementation(async (path: string) => {
      expect(path).toBe(`${extensionsRoot}/my-extension/1.0.0-0f1e2d3c/package.json`);

      return manifestOf("my-extension", "1.0.0");
    });

    const extensions = await extensionDiscovery.load();

    expect([...extensions.values()]).toEqual([
      {
        id: "my-extension",
        absolutePath: `${extensionsRoot}/my-extension/1.0.0-0f1e2d3c`,
        manifestPath: `${extensionsRoot}/my-extension/1.0.0-0f1e2d3c/package.json`,
        manifest: manifestOf("my-extension", "1.0.0"),
        isEnabled: false,
        isCompatible: true,
        isManaged: true,
        // Nothing recorded the install, so nothing claims it was verified.
        isVerified: false,
      },
    ]);
  });

  it("records a build it found on disk without a record, so the sweep does not collect it", async () => {
    readDirectoryMock.mockImplementation(async (directory: string) =>
      directory === extensionsRoot
        ? [directoryEntry("my-extension")]
        : directory === `${extensionsRoot}/my-extension`
          ? [directoryEntry("1.0.0-0f1e2d3c")]
          : [],
    );
    readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "1.0.0"));

    await extensionDiscovery.load();

    expect(installedExtensions.get("my-extension")).toEqual({
      name: "my-extension",
      path: `${extensionsRoot}/my-extension/1.0.0-0f1e2d3c`,
      version: "1.0.0",
      digest: "0f1e2d3c",
      verified: false,
    });
    expect(removePathMock).not.toHaveBeenCalled();
  });

  it("sweeps a build which is on disk but is not the live one", async () => {
    runInAction(() => {
      installedExtensions.set("my-extension", {
        name: "my-extension",
        path: `${extensionsRoot}/my-extension/2.0.0-abcdef01`,
        version: "2.0.0",
        digest: "abcdef01",
        verified: true,
      });
    });

    readDirectoryMock.mockImplementation(async (directory: string) =>
      directory === extensionsRoot
        ? [directoryEntry("my-extension")]
        : directory === `${extensionsRoot}/my-extension`
          ? [directoryEntry("1.0.0-0f1e2d3c"), directoryEntry("2.0.0-abcdef01")]
          : [],
    );
    readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "2.0.0"));

    const extensions = await extensionDiscovery.load();

    expect(extensions.get("my-extension")).toMatchObject({
      absolutePath: `${extensionsRoot}/my-extension/2.0.0-abcdef01`,
      isVerified: true,
    });
    expect(removePathMock).toHaveBeenCalledWith(`${extensionsRoot}/my-extension/1.0.0-0f1e2d3c`);
    expect(removePathMock).not.toHaveBeenCalledWith(`${extensionsRoot}/my-extension/2.0.0-abcdef01`);
  });

  describe("given the live build is recorded again at the same path with a different verified flag", () => {
    const buildPath = `${extensionsRoot}/my-extension/1.0.0-0f1e2d3c`;

    const record = (verified: boolean) =>
      runInAction(() => {
        installedExtensions.set("my-extension", {
          name: "my-extension",
          path: buildPath,
          version: "1.0.0",
          digest: "0f1e2d3c",
          source: { kind: "url", url: "https://example.com/my-extension-1.0.0.tgz" },
          verified,
        });
      });

    let events: string[];

    const registryFingerprint = () => extensionDiscovery["registryFingerprint"]();

    const rescan = async () => {
      vi.useFakeTimers();

      try {
        extensionDiscovery.handleWatchDirectoryEvent();
        await vi.runAllTimersAsync();
      } finally {
        vi.useRealTimers();
      }
    };

    beforeEach(async () => {
      readDirectoryMock.mockImplementation(async (directory: string) =>
        directory === extensionsRoot
          ? [directoryEntry("my-extension")]
          : directory === `${extensionsRoot}/my-extension`
            ? [directoryEntry("1.0.0-0f1e2d3c")]
            : [],
      );
      readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "1.0.0"));

      record(false);

      events = [];
      extensionDiscovery.events
        .on("add", (extension) => events.push(`add ${extension.isVerified}`))
        .on("remove", () => events.push("remove"))
        .on("verify", (extension) => events.push(`verify ${extension.isVerified}`));

      const extensions = await extensionDiscovery.load();

      expect(extensions.get("my-extension")?.isVerified).toBe(false);
    });

    it("rescans, because the registry fingerprint changes", () => {
      const before = registryFingerprint();

      record(true);

      expect(registryFingerprint()).not.toBe(before);
    });

    it("emits the build as verified, without removing or adding it", async () => {
      record(true);
      await rescan();

      expect(events).toEqual(["verify true"]);
    });

    it("emits the build as unverified when it is recorded so", async () => {
      record(true);
      await rescan();
      record(false);
      await rescan();

      expect(events).toEqual(["verify true", "verify false"]);
    });

    it("emits nothing when the flag did not change", async () => {
      await rescan();

      expect(events).toEqual([]);
    });

    it("does not delete the build it still serves", async () => {
      record(true);
      await rescan();

      expect(removePathMock).not.toHaveBeenCalledWith(buildPath);
    });
  });

  it("adopts the newest build and keeps the others when the record was lost", async () => {
    readDirectoryMock.mockImplementation(async (directory: string) =>
      directory === extensionsRoot
        ? [directoryEntry("my-extension")]
        : directory === `${extensionsRoot}/my-extension`
          ? [directoryEntry("1.0.0-0f1e2d3c"), directoryEntry("2.0.0-abcdef01")]
          : [],
    );
    readJsonFileMock.mockImplementation(async (path: string) =>
      manifestOf("my-extension", path.includes("2.0.0") ? "2.0.0" : "1.0.0"),
    );

    const extensions = await extensionDiscovery.load();

    expect(extensions.get("my-extension")).toMatchObject({
      absolutePath: `${extensionsRoot}/my-extension/2.0.0-abcdef01`,
    });
    expect(installedExtensions.get("my-extension")).toMatchObject({
      path: `${extensionsRoot}/my-extension/2.0.0-abcdef01`,
    });
    // The build which lost is kept until the adoption above has been read back
    // from the registry: an inference must not be able to delete anything.
    expect(removePathMock).not.toHaveBeenCalled();
  });

  it("keeps every build of an extension whose manifests cannot be read", async () => {
    readDirectoryMock.mockImplementation(async (directory: string) =>
      directory === extensionsRoot
        ? [directoryEntry("my-extension")]
        : directory === `${extensionsRoot}/my-extension`
          ? [directoryEntry("1.0.0-0f1e2d3c"), directoryEntry("2.0.0-abcdef01")]
          : [],
    );
    readJsonFileMock.mockImplementation(async () => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    });

    const extensions = await extensionDiscovery.load();

    expect(extensions.size).toBe(0);
    expect(removePathMock).not.toHaveBeenCalled();
  });

  it("discovers a development extension from the external path recorded for it", async () => {
    runInAction(() => {
      installedExtensions.set("dev-extension", {
        name: "dev-extension",
        path: "/home/someone/src/dev-extension",
        source: { kind: "directory", path: "/home/someone/src/dev-extension" },
        verified: false,
      });
    });

    readJsonFileMock.mockImplementation(async (path: string) => {
      expect(path).toBe("/home/someone/src/dev-extension/package.json");

      return manifestOf("dev-extension", "0.1.0");
    });

    const extensions = await extensionDiscovery.load();

    expect(extensions.get("dev-extension")).toMatchObject({
      absolutePath: "/home/someone/src/dev-extension",
      // No `<version>-<digest>` segment: unmanaged, and unverified by
      // construction.
      isManaged: false,
      isVerified: false,
    });
  });

  it("deletes the whole managed directory when uninstalling a managed extension", async () => {
    readDirectoryMock.mockImplementation(async (directory: string) =>
      directory === extensionsRoot
        ? [directoryEntry("my-extension")]
        : directory === `${extensionsRoot}/my-extension`
          ? [directoryEntry("1.0.0-0f1e2d3c")]
          : [],
    );
    readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "1.0.0"));

    await extensionDiscovery.load();
    removePathMock.mockClear();

    await extensionDiscovery.uninstallExtension("my-extension");

    expect(installedExtensions.has("my-extension")).toBe(false);
    expect(removePathMock).toHaveBeenCalledWith(`${extensionsRoot}/my-extension`);
  });

  describe("given an extension has stored credentials", () => {
    beforeEach(async () => {
      await storeCredentialsFile("my-extension");
      await storeCredentialsFile("other-extension");
    });

    it("removes them when uninstalling it as a managed extension", async () => {
      readDirectoryMock.mockImplementation(async (directory: string) =>
        directory === extensionsRoot
          ? [directoryEntry("my-extension")]
          : directory === `${extensionsRoot}/my-extension`
            ? [directoryEntry("1.0.0-0f1e2d3c")]
            : [],
      );
      readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "1.0.0"));

      await extensionDiscovery.load();
      await extensionDiscovery.uninstallExtension("my-extension");

      expect(await credentialsFileExists("my-extension")).toBe(false);
      expect(await credentialsFileExists("other-extension")).toBe(true);
    });

    it("removes them when uninstalling it as a development extension", async () => {
      runInAction(() => {
        installedExtensions.set("my-extension", {
          name: "my-extension",
          path: "/home/someone/src/my-extension",
          source: { kind: "directory", path: "/home/someone/src/my-extension" },
          verified: false,
        });
      });
      readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "0.1.0"));

      await extensionDiscovery.load();
      await extensionDiscovery.uninstallExtension("my-extension");

      expect(removePathMock).not.toHaveBeenCalledWith("/home/someone/src/my-extension");
      expect(await credentialsFileExists("my-extension")).toBe(false);
      expect(await credentialsFileExists("other-extension")).toBe(true);
    });

    it("uninstalls the extension even when they cannot be removed", async () => {
      di.override(
        extensionCredentialsStoreInjectable,
        () =>
          ({
            isAvailable: async () => false,
            get: vi.fn(),
            set: vi.fn(),
            delete: vi.fn(),
            keys: vi.fn(),
            remove: async () => {
              throw new Error("no removing today");
            },
          }) as unknown as ExtensionCredentialsStore,
      );
      runInAction(() => {
        installedExtensions.set("my-extension", {
          name: "my-extension",
          path: "/home/someone/src/my-extension",
          source: { kind: "directory", path: "/home/someone/src/my-extension" },
          verified: false,
        });
      });
      readJsonFileMock.mockImplementation(async () => manifestOf("my-extension", "0.1.0"));

      await extensionDiscovery.load();
      await expect(extensionDiscovery.uninstallExtension("my-extension")).resolves.toBeUndefined();

      expect(installedExtensions.has("my-extension")).toBe(false);
    });
  });

  it("forgets a development extension without deleting the directory it was registered from", async () => {
    runInAction(() => {
      installedExtensions.set("dev-extension", {
        name: "dev-extension",
        path: "/home/someone/src/dev-extension",
        source: { kind: "directory", path: "/home/someone/src/dev-extension" },
        verified: false,
      });
    });
    readJsonFileMock.mockImplementation(async () => manifestOf("dev-extension", "0.1.0"));

    await extensionDiscovery.load();
    removePathMock.mockClear();

    await extensionDiscovery.uninstallExtension("dev-extension");

    expect(installedExtensions.has("dev-extension")).toBe(false);
    expect(removePathMock).not.toHaveBeenCalled();
  });
});
