/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { parseCertificateRequest } from "../parse-certificate-request";
import { kubeletClientRequest, serverRequest } from "./certificate-requests.mock";

// The API gives the PEM base64 encoded once more
const asRequestField = (pem: string) => btoa(pem);

describe("parseCertificateRequest", () => {
  it("reads the subject and the key of a request without subject alternative names", () => {
    expect(parseCertificateRequest(asRequestField(kubeletClientRequest))).toEqual({
      subject: ["O=system:nodes", "CN=system:node:worker-1"],
      commonName: "system:node:worker-1",
      organizations: ["system:nodes"],
      dnsNames: [],
      ipAddresses: [],
      emailAddresses: [],
      uris: [],
      publicKey: "ECDSA P-256",
    });
  });

  it("reads every attribute of the subject and every kind of subject alternative name", () => {
    expect(parseCertificateRequest(asRequestField(serverRequest))).toEqual({
      subject: ["CN=app.example.com", "O=Example Ltd", "O=Developers", "OU=Platform"],
      commonName: "app.example.com",
      organizations: ["Example Ltd", "Developers"],
      dnsNames: ["app.example.com", "www.example.com"],
      ipAddresses: ["10.0.0.1", "2001:db8::1"],
      emailAddresses: ["admin@example.com"],
      uris: ["spiffe://example.com/app"],
      publicKey: "RSA 2048",
    });
  });

  it("reads a request labelled as a new one, as older tools write it", () => {
    const pem = kubeletClientRequest.replaceAll("CERTIFICATE REQUEST", "NEW CERTIFICATE REQUEST");

    expect(parseCertificateRequest(asRequestField(pem))?.commonName).toBe("system:node:worker-1");
  });

  it.each([
    ["no request", undefined],
    ["an empty request", ""],
    ["a request that is not base64", "not base64!"],
    ["a request without a PEM block", btoa("hello")],
    [
      "a PEM block that is not DER",
      btoa("-----BEGIN CERTIFICATE REQUEST-----\naGVsbG8=\n-----END CERTIFICATE REQUEST-----"),
    ],
    ["a truncated request", asRequestField(kubeletClientRequest.replace(/\n[^\n]*\n-----END/, "\n-----END"))],
  ])("gives nothing for %s", (_, request) => {
    expect(parseCertificateRequest(request)).toBeUndefined();
  });
});
