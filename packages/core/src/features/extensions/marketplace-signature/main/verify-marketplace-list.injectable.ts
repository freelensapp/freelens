/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createHash } from "node:crypto";
import { isObject } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { bundleFromJSON } from "@sigstore/bundle";
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify";
import {
  githubActionsIssuer,
  marketplaceListSignerIdentity,
  sigstoreBundleOf,
  unsignedMarketplaceListText,
} from "../common/marketplace-list-signature";
import getSigstoreTrustedRootInjectable from "./get-sigstore-trusted-root.injectable";
import { SigstoreUnreachableError } from "./tuf-fetcher";

import type { VerificationPolicy } from "@sigstore/verify";

import type { MarketplaceListSignature } from "../common/marketplace-list-signature";

export type VerifyMarketplaceList = (list: unknown) => Promise<MarketplaceListSignature>;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The policy `verify` of `sigstore` builds from `certificateIdentityURI` and
 * `certificateIssuer`.
 */
const marketplaceListPolicy: VerificationPolicy = {
  subjectAlternativeName: marketplaceListSignerIdentity,
  extensions: { issuer: githubActionsIssuer },
};

/**
 * Whether `sigstoreBundle` of a marketplace list attests the build provenance
 * of the rest of the list, signed by the workflow of the marketplace.
 *
 * The verifier checks the certificate chain against the trusted root of
 * Sigstore, which is kept up to date over TUF, the inclusion in the
 * transparency log, the signature of the envelope and the identity of the
 * signer, as `verify` of `sigstore` does. Which artifact the envelope is about
 * is left to the caller: here, the digest of the text.
 */
const verifyMarketplaceListInjectable = getInjectable({
  id: "verify-marketplace-list",

  instantiate: (di): VerifyMarketplaceList => {
    const getSigstoreTrustedRoot = di.inject(getSigstoreTrustedRootInjectable);

    return async (list) => {
      const bundle = sigstoreBundleOf(list);

      if (!isObject(list) || !bundle) {
        return { isSigned: false, reason: "the list is not signed" };
      }

      const doesNotVerify = (error: unknown) =>
        ({ isSigned: false, reason: `the signature of the list does not verify: ${errorMessage(error)}` }) as const;

      let signedEntity: ReturnType<typeof toSignedEntity>;

      try {
        signedEntity = toSignedEntity(bundleFromJSON(bundle));
      } catch (error) {
        return doesNotVerify(error);
      }

      let trustedRoot: Awaited<ReturnType<typeof getSigstoreTrustedRoot>>;

      try {
        trustedRoot = await getSigstoreTrustedRoot();
      } catch (error) {
        if (error instanceof SigstoreUnreachableError) {
          // Says nothing about the list: the network, the proxy or Sigstore
          // failed, and the user has something else to fix than the list.
          return { isSigned: false, reason: `the signature of the list cannot be checked: ${error.message}` };
        }

        return doesNotVerify(error);
      }

      try {
        new Verifier(toTrustMaterial(trustedRoot)).verify(signedEntity, marketplaceListPolicy);
      } catch (error) {
        return doesNotVerify(error);
      }

      const envelope = isObject(bundle.dsseEnvelope) ? bundle.dsseEnvelope : undefined;

      if (envelope?.payloadType !== "application/vnd.in-toto+json" || typeof envelope.payload !== "string") {
        return { isSigned: false, reason: "the signature of the list is not an in-toto attestation" };
      }

      const digest = createHash("sha256").update(unsignedMarketplaceListText(list), "utf8").digest("hex");

      try {
        const statement: unknown = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
        const subjects = isObject(statement) && Array.isArray(statement.subject) ? statement.subject : [];

        if (
          subjects.some((subject) => isObject(subject) && isObject(subject.digest) && subject.digest.sha256 === digest)
        ) {
          return { isSigned: true };
        }
      } catch (error) {
        return { isSigned: false, reason: `the signature of the list cannot be read: ${errorMessage(error)}` };
      }

      return { isSigned: false, reason: "the signature is not about this list" };
    };
  },

  causesSideEffects: true,
});

export default verifyMarketplaceListInjectable;
