/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { formatDuration } from "@freelensapp/utilities";
import styles from "./certificate-signing-requests.module.scss";

import type { CertificateSigningRequest } from "@freelensapp/kube-object";

/**
 * The color of the states of a request: an error once it is denied or its
 * signer failed, a warning while it waits for a decision.
 */
export function getStatesClassName(certificateSigningRequest: CertificateSigningRequest): string {
  const states = certificateSigningRequest.getStates();

  if (states.includes("Denied")) {
    return styles.denied;
  }

  if (states.includes("Failed")) {
    return styles.failed;
  }

  return states.includes("Pending") ? styles.pending : styles.approved;
}

/**
 * The states as `kubectl get csr` lists them, such as `Approved, Issued`.
 */
export function formatStates(certificateSigningRequest: CertificateSigningRequest): string {
  return certificateSigningRequest.getStates().join(", ");
}

/**
 * The duration a request asks the certificate for, in the units of the
 * REQUESTEDDURATION column of kubectl, or `undefined` when it leaves the
 * duration to the signer.
 */
export function formatRequestedDuration(certificateSigningRequest: CertificateSigningRequest): string | undefined {
  const expirationSeconds = certificateSigningRequest.getExpirationSeconds();

  return expirationSeconds === undefined ? undefined : formatDuration(expirationSeconds * 1000);
}
