/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { CertificateSigningRequest } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leafCertificate } from "../../../../../features/secret-certificates/__tests__/certificates.mock";
import { parseSecretCertificates } from "../../../../../features/secret-certificates/main/parse-certificates";
import requestSecretCertificatesInjectable from "../../../../../features/secret-certificates/renderer/request-secret-certificates.injectable";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import { renderFor } from "../../../test-utils/renderFor";
import { CertificateSigningRequestDetails } from "../certificate-signing-request-details";
import { kubeletClientRequest, serverRequest } from "./certificate-requests.mock";

import type {
  CertificateSigningRequestSpec,
  CertificateSigningRequestStatus,
  ClusterScopedMetadata,
  KubeJsonApiData,
} from "@freelensapp/kube-object";

import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";

import type { RequestSecretCertificates } from "../../../../../features/secret-certificates/renderer/request-secret-certificates.injectable";
import type { DiRender } from "../../../test-utils/renderFor";

type CertificateSigningRequestData = KubeJsonApiData<
  ClusterScopedMetadata,
  CertificateSigningRequestStatus,
  CertificateSigningRequestSpec
>;

const metadata = {
  name: "csr-abcde",
  resourceVersion: "1",
  uid: "csr-abcde",
  selfLink: "/apis/certificates.k8s.io/v1/certificatesigningrequests/csr-abcde",
};

const pendingKubeletRequestSpec: CertificateSigningRequestSpec = {
  request: btoa(kubeletClientRequest),
  signerName: "kubernetes.io/kube-apiserver-client-kubelet",
};

const pendingKubeletRequest: CertificateSigningRequestData = {
  apiVersion: "certificates.k8s.io/v1",
  kind: "CertificateSigningRequest",
  metadata,
  spec: pendingKubeletRequestSpec,
};

const issuedServerRequest: CertificateSigningRequestData = {
  apiVersion: "certificates.k8s.io/v1",
  kind: "CertificateSigningRequest",
  metadata,
  spec: {
    request: btoa(serverRequest),
    signerName: "kubernetes.io/kube-apiserver-client",
    expirationSeconds: 86400,
    usages: ["digital signature", "client auth"],
    username: "kubernetes-admin",
    uid: "aws-iam-authenticator:0123",
    groups: ["kubeadm:cluster-admins", "system:authenticated"],
    extra: { "authentication.kubernetes.io/credential-id": ["X509SHA256=abc"] },
  },
  status: {
    conditions: [
      {
        type: "Approved",
        status: "True",
        reason: "KubectlApprove",
        message: "This CSR was approved by kubectl certificate approve.",
        lastUpdateTime: "2026-12-17T10:00:00Z",
        lastTransitionTime: "2026-12-17T10:00:00Z",
      },
    ],
    certificate: btoa(leafCertificate),
  },
};

describe("CertificateSigningRequestDetails", () => {
  let render: DiRender;
  let result: RenderResult;
  let requestSecretCertificates: Mock<RequestSecretCertificates>;

  const renderDetails = (data: CertificateSigningRequestData) => {
    result = render(<CertificateSigningRequestDetails object={new CertificateSigningRequest(data)} />);
  };

  beforeEach(() => {
    const di = getDiForUnitTesting();

    // The main process parses the issued certificate; here the parser is
    // called directly instead of over the request channel.
    requestSecretCertificates = vi.fn<RequestSecretCertificates>(async (blocks) => parseSecretCertificates(blocks));
    di.override(requestSecretCertificatesInjectable, () => requestSecretCertificates);

    render = renderFor(di);
  });

  describe("given a pending request with only the required fields", () => {
    beforeEach(() => {
      renderDetails(pendingKubeletRequest);
    });

    it("shows the signer", () => {
      expect(result.getByText("kubernetes.io/kube-apiserver-client-kubelet")).toBeInTheDocument();
    });

    it("shows the request as pending", () => {
      expect(result.getByText("Pending")).toBeInTheDocument();
    });

    it("shows the subject and the key of the request", () => {
      expect(result.getByText("Common Name").nextSibling).toHaveTextContent("system:node:worker-1");
      expect(result.getByText("Organization").nextSibling).toHaveTextContent("system:nodes");
      expect(result.getByText("Public Key").nextSibling).toHaveTextContent("ECDSA P-256");
    });

    it("leaves out the subject as a whole, which says no more than its name and organization", () => {
      expect(result.queryByText("Subject")).not.toBeInTheDocument();
    });

    it("leaves out the fields the request does not have", () => {
      expect(result.queryByText("Requested Duration")).not.toBeInTheDocument();
      expect(result.queryByText("Usages")).not.toBeInTheDocument();
      expect(result.queryByText("Conditions")).not.toBeInTheDocument();
      expect(result.queryByText("Requestor")).not.toBeInTheDocument();
      expect(result.queryByText("DNS Names")).not.toBeInTheDocument();
    });

    it("does not look for an issued certificate", () => {
      expect(result.queryByText("Certificates")).not.toBeInTheDocument();
      expect(requestSecretCertificates).not.toHaveBeenCalled();
    });
  });

  describe("given an approved request with its certificate issued", () => {
    beforeEach(() => {
      renderDetails(issuedServerRequest);
    });

    it("shows the requested duration and the usages", () => {
      expect(result.getByText("Requested Duration").nextSibling).toHaveTextContent("24h");
      expect(result.getByText("digital signature")).toBeInTheDocument();
      expect(result.getByText("client auth")).toBeInTheDocument();
    });

    it("shows the request as approved and issued", () => {
      expect(result.getByText("Approved, Issued")).toBeInTheDocument();
    });

    it("shows the conditions", () => {
      const conditions = result.getByText("Conditions").nextSibling as HTMLElement;

      expect(conditions.querySelector(".badge")).toHaveTextContent("Approved");
    });

    it("shows the requestor with its groups and extra", () => {
      expect(result.getByText("Requestor")).toBeInTheDocument();
      expect(result.getByText("Username").nextSibling).toHaveTextContent("kubernetes-admin");
      expect(result.getByText("UID").nextSibling).toHaveTextContent("aws-iam-authenticator:0123");
      expect(result.getByText("kubeadm:cluster-admins")).toBeInTheDocument();
      expect(result.getByText("system:authenticated")).toBeInTheDocument();
      expect(result.getByText("authentication.kubernetes.io/credential-id").nextSibling).toHaveTextContent(
        "X509SHA256=abc",
      );
    });

    it("shows the names of the request", () => {
      expect(result.getByText("Subject").nextSibling).toHaveTextContent(
        "CN=app.example.com, O=Example Ltd, O=Developers, OU=Platform",
      );
      expect(result.getByText("DNS Names").nextSibling).toHaveTextContent("app.example.com, www.example.com");
      expect(result.getByText("IP Addresses").nextSibling).toHaveTextContent("10.0.0.1, 2001:db8::1");
      expect(result.getByText("Email Addresses").nextSibling).toHaveTextContent("admin@example.com");
      expect(result.getByText("URIs").nextSibling).toHaveTextContent("spiffe://example.com/app");
      expect(result.getByText("Public Key").nextSibling).toHaveTextContent("RSA 2048");
    });

    it("sends only the issued certificate to be read", () => {
      expect(requestSecretCertificates).toHaveBeenCalledWith([{ key: "status.certificate", pems: [leafCertificate] }]);
    });

    it("shows the issued certificate", async () => {
      const certificate = await result.findByTestId("status.certificate-certificate");

      expect(result.getByText("Certificates")).toBeInTheDocument();
      expect(certificate).toHaveTextContent("app.example.com");
      expect(certificate).toHaveTextContent("Example Root CA");
    });
  });

  it("shows a denied request as denied", () => {
    renderDetails({
      ...pendingKubeletRequest,
      status: { conditions: [{ type: "Denied", status: "True", reason: "KubectlDeny" }] },
    });

    expect(result.getAllByText("Denied")).not.toHaveLength(0);
    expect(result.queryByText("Pending")).not.toBeInTheDocument();
  });

  it("says so when the request cannot be read", () => {
    renderDetails({
      ...pendingKubeletRequest,
      spec: { ...pendingKubeletRequestSpec, request: btoa("not a request") },
    });

    expect(result.getByText("The request could not be read as a PEM encoded PKCS#10 request")).toBeInTheDocument();
    expect(result.queryByText("Common Name")).not.toBeInTheDocument();
  });
});
