/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createHash } from "node:crypto";
import { verify } from "sigstore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import {
  githubActionsIssuer,
  marketplaceListSignerIdentity,
  unsignedMarketplaceListText,
} from "../common/marketplace-list-signature";
import verifyMarketplaceListInjectable from "./verify-marketplace-list.injectable";

import type { VerifyMarketplaceList } from "./verify-marketplace-list.injectable";

vi.mock("sigstore", () => ({ verify: vi.fn() }));

const list = {
  apiVersion: "freelens.app/v1",
  kind: "MarketplaceExtensionList",
  items: [{ apiVersion: "freelens.app/v1", kind: "MarketplaceExtension", metadata: { name: "fluxcd" } }],
};

const digestOf = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

const bundleAbout = (digest: string, payloadType = "application/vnd.in-toto+json") => ({
  mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
  dsseEnvelope: {
    payloadType,
    payload: Buffer.from(
      JSON.stringify({ subject: [{ name: "extensions.unsigned.json", digest: { sha256: digest } }] }),
    ).toString("base64"),
  },
});

describe("verifyMarketplaceList", () => {
  let verifyMarketplaceList: VerifyMarketplaceList;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-directory-for-user-data");
    di.permitSideEffects(verifyMarketplaceListInjectable);
    vi.mocked(verify)
      .mockReset()
      .mockResolvedValue({} as Awaited<ReturnType<typeof verify>>);

    verifyMarketplaceList = di.inject(verifyMarketplaceListInjectable);
  });

  it("signs the list without its signature, as the marketplace prints it", () => {
    expect(unsignedMarketplaceListText({ ...list, sigstoreBundle: {} })).toBe(`${JSON.stringify(list, null, 2)}\n`);
  });

  it("verifies a list whose signature is about it, by the workflow of the marketplace", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({ isSigned: true });
    expect(verify).toHaveBeenCalledWith(bundle, {
      certificateIssuer: githubActionsIssuer,
      certificateIdentityURI: marketplaceListSignerIdentity,
      tufCachePath: "/some-directory-for-user-data/sigstore",
    });
  });

  it("does not depend on the order of the fields after the items", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ sigstoreBundle: bundle, ...list })).toEqual({ isSigned: true });
  });

  it("refuses a list without a signature", async () => {
    expect(await verifyMarketplaceList(list)).toEqual({ isSigned: false, reason: "the list is not signed" });
    expect(verify).not.toHaveBeenCalled();
  });

  it("refuses a list changed after it was signed", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));
    const changed = { ...list, items: [...list.items, list.items[0]] };

    expect(await verifyMarketplaceList({ ...changed, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature is not about this list",
    });
  });

  it("refuses a signature that Sigstore does not verify, such as one of another workflow", async () => {
    vi.mocked(verify).mockRejectedValue(new Error("certificate identity error"));

    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature of the list does not verify: certificate identity error",
    });
  });

  it("refuses a signature that is not an in-toto attestation", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)), "text/plain");

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature of the list is not an in-toto attestation",
    });
  });
});
