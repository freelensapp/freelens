/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "../kube-object";

import type { ClusterScopedMetadata } from "../api-types";

export interface CertificateSigningRequestSpec {
  /**
   * The PEM encoded PKCS#10 request, base64 encoded as every `[]byte` of the
   * API is in JSON.
   */
  request: string;
  signerName: string;

  /**
   * The duration of the certificate the requestor asks for. The signer may
   * issue one for a different duration.
   */
  expirationSeconds?: number;
  usages?: string[];

  /**
   * The user who created the request, filled in by the API server.
   */
  username?: string;
  uid?: string;
  groups?: string[];
  extra?: Partial<Record<string, string[]>>;
}

export interface CertificateSigningRequestCondition {
  /**
   * `Approved`, `Denied` or `Failed`, or a type a signer adds of its own.
   */
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastUpdateTime?: string;
  lastTransitionTime?: string;
}

export interface CertificateSigningRequestStatus {
  conditions?: CertificateSigningRequestCondition[];

  /**
   * The PEM encoded certificate the signer issued, base64 encoded.
   */
  certificate?: string;
}

/**
 * A state of a request, as `kubectl get csr` shows it in its CONDITION column.
 */
export type CertificateSigningRequestState = "Pending" | "Approved" | "Denied" | "Failed" | "Issued";

export class CertificateSigningRequest extends KubeObject<
  ClusterScopedMetadata,
  CertificateSigningRequestStatus,
  CertificateSigningRequestSpec
> {
  static readonly kind = "CertificateSigningRequest";

  static readonly namespaced = false;

  static readonly apiBase = "/apis/certificates.k8s.io/v1/certificatesigningrequests";

  getRequest(): string {
    return this.spec.request;
  }

  getSignerName(): string {
    return this.spec.signerName;
  }

  getExpirationSeconds(): number | undefined {
    return this.spec.expirationSeconds;
  }

  getUsages(): string[] {
    return this.spec.usages ?? [];
  }

  getUsername(): string | undefined {
    return this.spec.username;
  }

  getUid(): string | undefined {
    return this.spec.uid;
  }

  getGroups(): string[] {
    return this.spec.groups ?? [];
  }

  getExtra(): Partial<Record<string, string[]>> {
    return this.spec.extra ?? {};
  }

  getConditions(): CertificateSigningRequestCondition[] {
    return this.status?.conditions ?? [];
  }

  getCertificate(): string | undefined {
    return this.status?.certificate || undefined;
  }

  private hasCondition(type: string): boolean {
    return this.getConditions().some((condition) => condition.type === type && condition.status === "True");
  }

  /**
   * The states of the request, in the order `kubectl get csr` lists them:
   * `Denied`, else `Approved`, else `Pending`, then `Failed` when the signer
   * failed, and `Issued` when the certificate is there.
   */
  getStates(): CertificateSigningRequestState[] {
    const states: CertificateSigningRequestState[] = [];

    if (this.hasCondition("Denied")) {
      states.push("Denied");
    } else if (this.hasCondition("Approved")) {
      states.push("Approved");
    } else {
      states.push("Pending");
    }

    if (this.hasCondition("Failed")) {
      states.push("Failed");
    }

    if (this.getCertificate()) {
      states.push("Issued");
    }

    return states;
  }
}
