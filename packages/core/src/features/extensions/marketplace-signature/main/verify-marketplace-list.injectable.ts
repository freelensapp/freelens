/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createHash } from "node:crypto";
import path from "node:path";
import { isObject } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { verify } from "sigstore";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import {
  githubActionsIssuer,
  marketplaceListSignerIdentity,
  sigstoreBundleOf,
  unsignedMarketplaceListText,
} from "../common/marketplace-list-signature";

import type { MarketplaceListSignature } from "../common/marketplace-list-signature";

export type VerifyMarketplaceList = (list: unknown) => Promise<MarketplaceListSignature>;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Whether `sigstoreBundle` of a marketplace list attests the build provenance
 * of the rest of the list, signed by the workflow of the marketplace.
 *
 * `verify` checks the certificate chain against the trusted root of Sigstore,
 * which it keeps up to date over TUF, the inclusion in the transparency log,
 * the signature of the envelope and the identity of the signer. Which artifact
 * the envelope is about is left to the caller: here, the digest of the text.
 */
const verifyMarketplaceListInjectable = getInjectable({
  id: "verify-marketplace-list",

  instantiate: (di): VerifyMarketplaceList => {
    const tufCachePath = path.join(di.inject(directoryForUserDataInjectable), "sigstore");

    return async (list) => {
      const bundle = sigstoreBundleOf(list);

      if (!isObject(list) || !bundle) {
        return { isSigned: false, reason: "the list is not signed" };
      }

      try {
        await verify(bundle as Parameters<typeof verify>[0], {
          certificateIssuer: githubActionsIssuer,
          certificateIdentityURI: marketplaceListSignerIdentity,
          tufCachePath,
        });
      } catch (error) {
        return { isSigned: false, reason: `the signature of the list does not verify: ${errorMessage(error)}` };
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
