/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { CertificateSigningRequest } from "./certificate-signing-request";

import type { ClusterScopedMetadata, KubeJsonApiData } from "../api-types";
import type {
  CertificateSigningRequestCondition,
  CertificateSigningRequestSpec,
  CertificateSigningRequestStatus,
} from "./certificate-signing-request";

const certificateSigningRequest = (
  data: Partial<
    KubeJsonApiData<ClusterScopedMetadata, CertificateSigningRequestStatus, CertificateSigningRequestSpec>
  > = {},
) =>
  new CertificateSigningRequest({
    apiVersion: "certificates.k8s.io/v1",
    kind: "CertificateSigningRequest",
    metadata: {
      name: "csr-abcde",
      resourceVersion: "1",
      uid: "csr-abcde",
      selfLink: "/apis/certificates.k8s.io/v1/certificatesigningrequests/csr-abcde",
    },
    spec: {
      request: "cmVxdWVzdA==",
      signerName: "kubernetes.io/kube-apiserver-client-kubelet",
    },
    ...data,
  });

const condition = (type: string, status = "True"): CertificateSigningRequestCondition => ({
  type,
  status,
  reason: `${type}Reason`,
});

describe("CertificateSigningRequest", () => {
  it("gives the fields of a spec with only the required ones", () => {
    const request = certificateSigningRequest();

    expect(request.getRequest()).toBe("cmVxdWVzdA==");
    expect(request.getSignerName()).toBe("kubernetes.io/kube-apiserver-client-kubelet");
    expect(request.getExpirationSeconds()).toBeUndefined();
    expect(request.getUsages()).toEqual([]);
    expect(request.getUsername()).toBeUndefined();
    expect(request.getUid()).toBeUndefined();
    expect(request.getGroups()).toEqual([]);
    expect(request.getExtra()).toEqual({});
    expect(request.getConditions()).toEqual([]);
    expect(request.getCertificate()).toBeUndefined();
  });

  it("gives the requestor and what it asks for", () => {
    const request = certificateSigningRequest({
      spec: {
        request: "cmVxdWVzdA==",
        signerName: "kubernetes.io/kube-apiserver-client",
        expirationSeconds: 86400,
        usages: ["digital signature", "client auth"],
        username: "kubernetes-admin",
        uid: "0123",
        groups: ["kubeadm:cluster-admins", "system:authenticated"],
        extra: { "authentication.kubernetes.io/credential-id": ["X509SHA256=abc"] },
      },
    });

    expect(request.getExpirationSeconds()).toBe(86400);
    expect(request.getUsages()).toEqual(["digital signature", "client auth"]);
    expect(request.getUsername()).toBe("kubernetes-admin");
    expect(request.getUid()).toBe("0123");
    expect(request.getGroups()).toEqual(["kubeadm:cluster-admins", "system:authenticated"]);
    expect(request.getExtra()).toEqual({ "authentication.kubernetes.io/credential-id": ["X509SHA256=abc"] });
  });

  describe("getStates()", () => {
    it.each([
      ["a request without a status", undefined, ["Pending"]],
      ["a request without conditions", {}, ["Pending"]],
      ["an approved request", { conditions: [condition("Approved")] }, ["Approved"]],
      [
        "an approved and issued request",
        { conditions: [condition("Approved")], certificate: "Y2VydA==" },
        ["Approved", "Issued"],
      ],
      ["a denied request", { conditions: [condition("Denied")] }, ["Denied"]],
      [
        "a request whose signer failed",
        { conditions: [condition("Approved"), condition("Failed")] },
        ["Approved", "Failed"],
      ],
      ["a request with a condition that is not true", { conditions: [condition("Approved", "False")] }, ["Pending"]],
      ["a request with an empty certificate", { conditions: [condition("Approved")], certificate: "" }, ["Approved"]],
    ] as [string, CertificateSigningRequestStatus | undefined, string[]][])(
      "lists the states of %s",
      (_, status, states) => {
        expect(certificateSigningRequest({ status }).getStates()).toEqual(states);
      },
    );

    it("lists a denied request as denied even when it was approved before", () => {
      expect(
        certificateSigningRequest({ status: { conditions: [condition("Approved"), condition("Denied")] } }).getStates(),
      ).toEqual(["Denied"]);
    });
  });
});
