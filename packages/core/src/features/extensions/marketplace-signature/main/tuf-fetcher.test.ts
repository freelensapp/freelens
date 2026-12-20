/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import seeds from "@sigstore/tuf/seeds.json";
import { DownloadHTTPError } from "tuf-js/dist/error.js";
import { MockAgent } from "undici";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import httpsAgentInjectable from "../../../../main/fetch/https-agent.injectable";
import proxyFetchInjectable from "../../../../main/fetch/proxy-fetch.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import getSigstoreTrustedRootInjectable, { sigstoreTufMirrorUrl } from "./get-sigstore-trusted-root.injectable";
import { ProxyFetchTufFetcher, SigstoreUnreachableError } from "./tuf-fetcher";

import type { DiContainer } from "@ogre-tools/injectable";

describe("the fetcher of the TUF metadata of Sigstore", () => {
  let di: DiContainer;
  let agent: MockAgent;
  let fetcher: ProxyFetchTufFetcher;

  const repository = () => agent.get(sigstoreTufMirrorUrl);

  beforeEach(() => {
    // The dispatcher of `https-agent.injectable.ts` is what carries the proxy
    // of the preferences and the certificate authorities; a mock stands for
    // it, and refuses whatever does not go through it.
    agent = new MockAgent();
    agent.disableNetConnect();

    di = getDiForUnitTesting();
    di.override(httpsAgentInjectable, () => () => agent);

    fetcher = new ProxyFetchTufFetcher(di.inject(proxyFetchInjectable), { retries: 1 });
  });

  afterEach(async () => {
    await agent.close();
  });

  it("downloads through the dispatcher of the preferences", async () => {
    repository().intercept({ path: "/timestamp.json" }).reply(200, "the timestamp");

    expect((await fetcher.downloadBytes(`${sigstoreTufMirrorUrl}/timestamp.json`, 1024)).toString()).toBe(
      "the timestamp",
    );
    agent.assertNoPendingInterceptors();
    expect(fetcher.unreachable).toBeUndefined();
  });

  it("tells the updater that a file is missing in the way it expects, and not as a failure of the network", async () => {
    repository().intercept({ path: "/13.root.json" }).reply(404, "");

    const error = await fetcher.downloadBytes(`${sigstoreTufMirrorUrl}/13.root.json`, 1024).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DownloadHTTPError);
    expect(error).toMatchObject({ statusCode: 404 });
    expect(fetcher.unreachable).toBeUndefined();
  });

  it("repeats a request that failed on the server", async () => {
    repository().intercept({ path: "/timestamp.json" }).reply(503, "");
    repository().intercept({ path: "/timestamp.json" }).reply(200, "the timestamp");

    expect((await fetcher.downloadBytes(`${sigstoreTufMirrorUrl}/timestamp.json`, 1024)).toString()).toBe(
      "the timestamp",
    );
    expect(fetcher.unreachable).toBeUndefined();
  });

  it("records a request that fails on the network, after repeating it", async () => {
    repository()
      .intercept({ path: "/timestamp.json" })
      .replyWithError(new Error("connect ECONNREFUSED 127.0.0.1:3128"))
      .times(2);

    const error = await fetcher.downloadBytes(`${sigstoreTufMirrorUrl}/timestamp.json`, 1024).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SigstoreUnreachableError);
    expect(fetcher.unreachable).toBe(error);
    expect(fetcher.unreachable?.message).toContain(`cannot download ${sigstoreTufMirrorUrl}/timestamp.json`);
    expect(fetcher.unreachable?.message).toContain("connect ECONNREFUSED 127.0.0.1:3128");
    agent.assertNoPendingInterceptors();
  });

  it("records a server that keeps failing", async () => {
    repository().intercept({ path: "/timestamp.json" }).reply(502, "").times(2);

    const error = await fetcher.downloadBytes(`${sigstoreTufMirrorUrl}/timestamp.json`, 1024).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DownloadHTTPError);
    expect(fetcher.unreachable?.message).toContain("the server answered 502");
  });

  describe("the trusted root", () => {
    let userData: string;

    const rootVersionOfSeed = () => {
      const seed = (seeds as Record<string, { "root.json": string }>)[sigstoreTufMirrorUrl];
      const root = JSON.parse(Buffer.from(seed["root.json"], "base64").toString("utf8")) as {
        signed: { version: number };
      };

      return root.signed.version;
    };

    beforeEach(() => {
      userData = fs.mkdtempSync(path.join(os.tmpdir(), "freelens-sigstore-"));
      di.override(directoryForUserDataInjectable, () => userData);
      di.permitSideEffects(getSigstoreTrustedRootInjectable);
    });

    afterEach(() => {
      fs.rmSync(userData, { recursive: true, force: true });
    });

    it("is updated from the root of @sigstore/tuf, through the dispatcher, and reports the network as unreachable", async () => {
      const nextRoot = `/${rootVersionOfSeed() + 1}.root.json`;

      repository()
        .intercept({ path: nextRoot })
        .replyWithError(new Error("connect ECONNREFUSED 127.0.0.1:3128"))
        .times(3);

      const error = await di
        .inject(getSigstoreTrustedRootInjectable)()
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(SigstoreUnreachableError);
      expect((error as Error).message).toBe(
        `cannot download ${sigstoreTufMirrorUrl}${nextRoot}: fetch failed: connect ECONNREFUSED 127.0.0.1:3128`,
      );
      expect(fs.existsSync(path.join(userData, "sigstore", "tuf-repo-cdn.sigstore.dev", "root.json"))).toBe(true);
      agent.assertNoPendingInterceptors();
    });
  });
});
