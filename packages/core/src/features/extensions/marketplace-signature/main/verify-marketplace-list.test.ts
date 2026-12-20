/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createHash } from "node:crypto";
import { bundleFromJSON } from "@sigstore/bundle";
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import {
  githubActionsIssuer,
  marketplaceListSignerIdentity,
  unsignedMarketplaceListText,
} from "../common/marketplace-list-signature";
import getSigstoreTrustedRootInjectable from "./get-sigstore-trusted-root.injectable";
import { SigstoreUnreachableError } from "./tuf-fetcher";
import verifyMarketplaceListInjectable from "./verify-marketplace-list.injectable";

import type { TrustedRoot } from "@sigstore/protobuf-specs";

import type { VerifyMarketplaceList } from "./verify-marketplace-list.injectable";

const verifierVerify = vi.fn();

vi.mock("@sigstore/bundle", () => ({ bundleFromJSON: vi.fn((bundle: unknown) => ({ deserialized: bundle })) }));
vi.mock("@sigstore/verify", () => ({
  toSignedEntity: vi.fn((bundle: unknown) => ({ signedEntityOf: bundle })),
  toTrustMaterial: vi.fn((root: unknown) => ({ trustMaterialOf: root })),
  Verifier: vi.fn(function Verifier() {
    return { verify: verifierVerify };
  }),
}));

const trustedRoot = { mediaType: "application/vnd.dev.sigstore.trustedroot+json;version=0.1" } as TrustedRoot;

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
  let getSigstoreTrustedRoot: ReturnType<typeof vi.fn<() => Promise<TrustedRoot>>>;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    getSigstoreTrustedRoot = vi.fn(async () => trustedRoot);
    di.override(getSigstoreTrustedRootInjectable, () => getSigstoreTrustedRoot);
    di.permitSideEffects(verifyMarketplaceListInjectable);
    verifierVerify.mockReset().mockReturnValue({});
    vi.mocked(Verifier).mockClear();

    verifyMarketplaceList = di.inject(verifyMarketplaceListInjectable);
  });

  it("signs the list without its signature, as the marketplace prints it", () => {
    expect(unsignedMarketplaceListText({ ...list, sigstoreBundle: {} })).toBe(`${JSON.stringify(list, null, 2)}\n`);
  });

  it("verifies a list whose signature is about it, by the workflow of the marketplace", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({ isSigned: true });
    expect(bundleFromJSON).toHaveBeenCalledWith(bundle);
    expect(toSignedEntity).toHaveBeenCalledWith({ deserialized: bundle });
    expect(toTrustMaterial).toHaveBeenCalledWith(trustedRoot);
    expect(Verifier).toHaveBeenCalledWith({ trustMaterialOf: trustedRoot });
    expect(verifierVerify).toHaveBeenCalledWith(
      { signedEntityOf: { deserialized: bundle } },
      {
        subjectAlternativeName: marketplaceListSignerIdentity,
        extensions: { issuer: githubActionsIssuer },
      },
    );
  });

  it("does not depend on the order of the fields after the items", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ sigstoreBundle: bundle, ...list })).toEqual({ isSigned: true });
  });

  it("refuses a list without a signature", async () => {
    expect(await verifyMarketplaceList(list)).toEqual({ isSigned: false, reason: "the list is not signed" });
    expect(getSigstoreTrustedRoot).not.toHaveBeenCalled();
    expect(verifierVerify).not.toHaveBeenCalled();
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
    verifierVerify.mockImplementation(() => {
      throw new Error("certificate identity error");
    });

    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature of the list does not verify: certificate identity error",
    });
  });

  it("reports a trust root of Sigstore that cannot be downloaded as such, and not as a list without a signature", async () => {
    getSigstoreTrustedRoot.mockRejectedValue(
      new SigstoreUnreachableError(
        "https://tuf-repo-cdn.sigstore.dev/14.root.json",
        new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:3128") }),
      ),
    );

    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason:
        "the signature of the list cannot be checked: cannot download https://tuf-repo-cdn.sigstore.dev/14.root.json: fetch failed: connect ECONNREFUSED 127.0.0.1:3128",
    });
    expect(verifierVerify).not.toHaveBeenCalled();
  });

  it("refuses a signature when the metadata of Sigstore does not verify", async () => {
    getSigstoreTrustedRoot.mockRejectedValue(new Error("expired timestamp"));

    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature of the list does not verify: expired timestamp",
    });
  });

  it("refuses a signature that is not a bundle of Sigstore, without downloading anything", async () => {
    vi.mocked(bundleFromJSON).mockImplementationOnce(() => {
      throw new Error("invalid bundle");
    });

    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)));

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature of the list does not verify: invalid bundle",
    });
    expect(getSigstoreTrustedRoot).not.toHaveBeenCalled();
  });

  it("refuses a signature that is not an in-toto attestation", async () => {
    const bundle = bundleAbout(digestOf(unsignedMarketplaceListText(list)), "text/plain");

    expect(await verifyMarketplaceList({ ...list, sigstoreBundle: bundle })).toEqual({
      isSigned: false,
      reason: "the signature of the list is not an in-toto attestation",
    });
  });
});
