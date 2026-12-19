/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import fs from "node:fs";
import path from "node:path";
import { getInjectable } from "@ogre-tools/injectable";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import seeds from "@sigstore/tuf/seeds.json";
import { Updater } from "tuf-js";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import proxyFetchInjectable from "../../../../main/fetch/proxy-fetch.injectable";
import { ProxyFetchTufFetcher } from "./tuf-fetcher";

export type GetSigstoreTrustedRoot = () => Promise<TrustedRoot>;

export const sigstoreTufMirrorUrl = "https://tuf-repo-cdn.sigstore.dev";

const trustedRootTarget = "trusted_root.json";

interface RepositorySeed {
  "root.json": string;
  targets: Record<string, string>;
}

/**
 * Copies the root of the repository that comes with `@sigstore/tuf` into the
 * cache, with the targets that come with it, unless the cache has a root. This
 * root is where the chain of trust of TUF starts: every newer root has to be
 * signed by the one before it.
 */
const seedCache = (cachePath: string, targetsPath: string) => {
  fs.mkdirSync(targetsPath, { recursive: true });

  const rootPath = path.join(cachePath, "root.json");

  if (fs.existsSync(rootPath)) {
    return;
  }

  const seed = (seeds as Record<string, RepositorySeed | undefined>)[sigstoreTufMirrorUrl];

  if (!seed) {
    throw new Error(`@sigstore/tuf has no root of ${sigstoreTufMirrorUrl}`);
  }

  fs.writeFileSync(rootPath, Buffer.from(seed["root.json"], "base64"));

  for (const [name, content] of Object.entries(seed.targets)) {
    fs.writeFileSync(path.join(targetsPath, name), Buffer.from(content, "base64"));
  }
};

/**
 * The trusted root of Sigstore, kept up to date over TUF, as `sigstore` does,
 * but downloaded through `proxyFetch`, so through the proxy of the preferences.
 *
 * The updater verifies the chain of the metadata from the cached root to the
 * target, and the target against its digest in the metadata, so the trusted
 * root is never taken from the network unverified. A download that fails for
 * a reason of the network rejects with a `SigstoreUnreachableError`.
 */
const getSigstoreTrustedRootInjectable = getInjectable({
  id: "get-sigstore-trusted-root",

  instantiate: (di): GetSigstoreTrustedRoot => {
    const proxyFetch = di.inject(proxyFetchInjectable);
    // The layout of `@sigstore/tuf`, so that the cache it left is reused.
    const cachePath = path.join(
      di.inject(directoryForUserDataInjectable),
      "sigstore",
      encodeURIComponent(new URL(sigstoreTufMirrorUrl).host),
    );
    const targetsPath = path.join(cachePath, "targets");

    const getTrustedRoot = async () => {
      seedCache(cachePath, targetsPath);

      const fetcher = new ProxyFetchTufFetcher(proxyFetch);

      try {
        const updater = new Updater({
          metadataBaseUrl: sigstoreTufMirrorUrl,
          metadataDir: cachePath,
          targetBaseUrl: `${sigstoreTufMirrorUrl}/targets`,
          targetDir: targetsPath,
          fetcher,
        });
        const targetInfo = await updater.getTargetInfo(trustedRootTarget);

        if (!targetInfo) {
          throw new Error(`the TUF repository of Sigstore has no ${trustedRootTarget}`);
        }

        const targetPath = (await updater.findCachedTarget(targetInfo)) ?? (await updater.downloadTarget(targetInfo));

        return TrustedRoot.fromJSON(JSON.parse(await fs.promises.readFile(targetPath, "utf8")));
      } catch (error) {
        throw fetcher.unreachable ?? error;
      }
    };

    // One update at a time, as they share the cache.
    let queue: Promise<unknown> = Promise.resolve();

    return () => {
      const trustedRoot = queue.then(getTrustedRoot);

      queue = trustedRoot.catch(() => undefined);

      return trustedRoot;
    };
  },

  causesSideEffects: true,
});

export default getSigstoreTrustedRootInjectable;
