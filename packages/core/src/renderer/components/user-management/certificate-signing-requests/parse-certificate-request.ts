/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * What the details of a CertificateSigningRequest show of its PKCS#10
 * request: the subject and the names the requestor asks the certificate for.
 */
export interface CertificateRequestInfo {
  /**
   * Every attribute of the subject, in the order of the request, as
   * `CN=…`, `O=…`.
   */
  subject: string[];
  commonName?: string;
  organizations: string[];
  dnsNames: string[];
  ipAddresses: string[];
  emailAddresses: string[];
  uris: string[];

  /**
   * The algorithm of the public key, with its size or curve when known, as
   * `RSA 2048` or `ECDSA P-256`.
   */
  publicKey?: string;
}

interface DerElement {
  tag: number;
  start: number;
  end: number;
}

class DerError extends Error {}

/**
 * Reads the element at `offset` of DER encoded bytes. Only the low tag
 * numbers and the definite lengths of DER are accepted.
 */
function readElement(bytes: Uint8Array, offset: number, limit: number): DerElement {
  if (offset + 2 > limit) {
    throw new DerError("Truncated element");
  }

  const tag = bytes[offset];

  if ((tag & 0x1f) === 0x1f) {
    throw new DerError("High tag numbers are not supported");
  }

  let length = bytes[offset + 1];
  let start = offset + 2;

  if (length & 0x80) {
    const lengthBytes = length & 0x7f;

    if (lengthBytes === 0 || lengthBytes > 4 || start + lengthBytes > limit) {
      throw new DerError("Unsupported length");
    }

    length = 0;

    for (let index = 0; index < lengthBytes; index++) {
      length = length * 256 + bytes[start + index];
    }

    start += lengthBytes;
  }

  const end = start + length;

  if (end > limit) {
    throw new DerError("Truncated element");
  }

  return { tag, start, end };
}

function childrenOf(bytes: Uint8Array, element: DerElement): DerElement[] {
  const children: DerElement[] = [];

  for (let offset = element.start; offset < element.end; ) {
    const child = readElement(bytes, offset, element.end);

    children.push(child);
    offset = child.end;
  }

  return children;
}

function expectTag(element: DerElement | undefined, tag: number): DerElement {
  if (!element || element.tag !== tag) {
    throw new DerError(`Expected the tag ${tag}`);
  }

  return element;
}

const sequenceTag = 0x30;
const setTag = 0x31;
const oidTag = 0x06;
const octetStringTag = 0x04;
const bitStringTag = 0x03;
const integerTag = 0x02;
const attributesTag = 0xa0;

function readOid(bytes: Uint8Array, element: DerElement): string {
  const content = bytes.subarray(element.start, element.end);

  if (content.length === 0) {
    throw new DerError("Empty object identifier");
  }

  const firstArc = Math.min(Math.floor(content[0] / 40), 2);
  const parts = [firstArc, content[0] - firstArc * 40];
  let value = 0;

  for (const byte of content.subarray(1)) {
    value = value * 128 + (byte & 0x7f);

    if (!(byte & 0x80)) {
      parts.push(value);
      value = 0;
    }
  }

  return parts.join(".");
}

function readString(bytes: Uint8Array, element: DerElement): string {
  const content = bytes.subarray(element.start, element.end);

  switch (element.tag) {
    // BMPString
    case 0x1e:
      return new TextDecoder("utf-16be").decode(content);
    // UniversalString
    case 0x1c: {
      let text = "";

      for (let index = 0; index + 3 < content.length; index += 4) {
        text += String.fromCodePoint(
          ((content[index] << 24) | (content[index + 1] << 16) | (content[index + 2] << 8) | content[index + 3]) >>> 0,
        );
      }

      return text;
    }
    // UTF8String, and the ASCII ones which UTF-8 decodes the same
    default:
      return new TextDecoder("utf-8").decode(content);
  }
}

const attributeTypeNames: Partial<Record<string, string>> = {
  "2.5.4.3": "CN",
  "2.5.4.4": "SN",
  "2.5.4.5": "SERIALNUMBER",
  "2.5.4.6": "C",
  "2.5.4.7": "L",
  "2.5.4.8": "ST",
  "2.5.4.9": "STREET",
  "2.5.4.10": "O",
  "2.5.4.11": "OU",
  "2.5.4.12": "T",
  "2.5.4.17": "POSTALCODE",
  "2.5.4.42": "GN",
  "0.9.2342.19200300.100.1.1": "UID",
  "0.9.2342.19200300.100.1.25": "DC",
  "1.2.840.113549.1.9.1": "EMAILADDRESS",
};

const extensionRequestOid = "1.2.840.113549.1.9.14";
const subjectAltNameOid = "2.5.29.17";

const namedCurves: Partial<Record<string, string>> = {
  "1.2.840.10045.3.1.7": "P-256",
  "1.3.132.0.34": "P-384",
  "1.3.132.0.35": "P-521",
};

function formatIpAddress(content: Uint8Array): string {
  if (content.length === 4) {
    return Array.from(content).join(".");
  }

  if (content.length === 16) {
    const groups: string[] = [];

    for (let index = 0; index < 16; index += 2) {
      groups.push(((content[index] << 8) | content[index + 1]).toString(16));
    }

    // The longest run of two or more zero groups is written as "::"
    let bestStart = -1;
    let bestLength = 0;

    for (let index = 0; index < groups.length; ) {
      if (groups[index] !== "0") {
        index++;
        continue;
      }

      let length = 0;

      while (index + length < groups.length && groups[index + length] === "0") {
        length++;
      }

      if (length > bestLength && length > 1) {
        bestStart = index;
        bestLength = length;
      }

      index += length;
    }

    if (bestStart === -1) {
      return groups.join(":");
    }

    return `${groups.slice(0, bestStart).join(":")}::${groups.slice(bestStart + bestLength).join(":")}`;
  }

  return Array.from(content, (byte) => byte.toString(16).padStart(2, "0")).join(":");
}

function readSubject(bytes: Uint8Array, name: DerElement, info: CertificateRequestInfo) {
  for (const relativeName of childrenOf(bytes, expectTag(name, sequenceTag))) {
    for (const attribute of childrenOf(bytes, expectTag(relativeName, setTag))) {
      const [type, value] = childrenOf(bytes, expectTag(attribute, sequenceTag));
      const oid = readOid(bytes, expectTag(type, oidTag));

      if (!value) {
        continue;
      }

      const text = readString(bytes, value);
      const typeName = attributeTypeNames[oid] ?? oid;

      info.subject.push(`${typeName}=${text}`);

      if (typeName === "CN") {
        info.commonName ??= text;
      } else if (typeName === "O") {
        info.organizations.push(text);
      }
    }
  }
}

function readSubjectAltNames(bytes: Uint8Array, generalNames: DerElement, info: CertificateRequestInfo) {
  for (const generalName of childrenOf(bytes, expectTag(generalNames, sequenceTag))) {
    const content = bytes.subarray(generalName.start, generalName.end);

    switch (generalName.tag) {
      // rfc822Name
      case 0x81:
        info.emailAddresses.push(new TextDecoder("utf-8").decode(content));
        break;
      // dNSName
      case 0x82:
        info.dnsNames.push(new TextDecoder("utf-8").decode(content));
        break;
      // uniformResourceIdentifier
      case 0x86:
        info.uris.push(new TextDecoder("utf-8").decode(content));
        break;
      // iPAddress
      case 0x87:
        info.ipAddresses.push(formatIpAddress(content));
        break;
    }
  }
}

function readAttributes(bytes: Uint8Array, attributes: DerElement, info: CertificateRequestInfo) {
  for (const attribute of childrenOf(bytes, attributes)) {
    const [type, values] = childrenOf(bytes, expectTag(attribute, sequenceTag));

    if (readOid(bytes, expectTag(type, oidTag)) !== extensionRequestOid) {
      continue;
    }

    for (const extensions of childrenOf(bytes, expectTag(values, setTag))) {
      for (const extension of childrenOf(bytes, expectTag(extensions, sequenceTag))) {
        const fields = childrenOf(bytes, expectTag(extension, sequenceTag));

        if (readOid(bytes, expectTag(fields[0], oidTag)) !== subjectAltNameOid) {
          continue;
        }

        // `critical` is optional, so the value is the last field
        const value = expectTag(fields[fields.length - 1], octetStringTag);

        readSubjectAltNames(bytes, readElement(bytes, value.start, value.end), info);
      }
    }
  }
}

function integerBits(bytes: Uint8Array, integer: DerElement): number {
  let start = integer.start;

  while (start < integer.end - 1 && bytes[start] === 0) {
    start++;
  }

  const length = integer.end - start;

  return length > 0 ? (length - 1) * 8 + (32 - Math.clz32(bytes[start])) : 0;
}

function readPublicKey(bytes: Uint8Array, subjectPublicKeyInfo: DerElement): string | undefined {
  const [algorithm, subjectPublicKey] = childrenOf(bytes, expectTag(subjectPublicKeyInfo, sequenceTag));
  const [algorithmOid, parameters] = childrenOf(bytes, expectTag(algorithm, sequenceTag));

  switch (readOid(bytes, expectTag(algorithmOid, oidTag))) {
    case "1.2.840.113549.1.1.1": {
      const key = expectTag(subjectPublicKey, bitStringTag);
      // The first byte of a BIT STRING counts its unused bits
      const [modulus] = childrenOf(bytes, expectTag(readElement(bytes, key.start + 1, key.end), sequenceTag));

      return `RSA ${integerBits(bytes, expectTag(modulus, integerTag))}`;
    }
    case "1.2.840.10045.2.1": {
      const curve = parameters?.tag === oidTag ? readOid(bytes, parameters) : undefined;
      const curveName = curve && (namedCurves[curve] ?? curve);

      return curveName ? `ECDSA ${curveName}` : "ECDSA";
    }
    case "1.3.101.112":
      return "Ed25519";
    case "1.3.101.113":
      return "Ed448";
    default:
      return undefined;
  }
}

const pemRequestBlock =
  /-----BEGIN (?:NEW )?CERTIFICATE REQUEST-----([\s\S]*?)-----END (?:NEW )?CERTIFICATE REQUEST-----/;

/**
 * Reads the `request` of a CertificateSigningRequest: a PEM encoded PKCS#10
 * request, base64 encoded once more by the API. Returns `undefined` when it
 * holds no request that can be read.
 */
export function parseCertificateRequest(request: string | undefined): CertificateRequestInfo | undefined {
  if (!request) {
    return undefined;
  }

  try {
    const pem = pemRequestBlock.exec(atob(request));

    if (!pem) {
      return undefined;
    }

    const bytes = Uint8Array.from(atob(pem[1].replace(/\s+/g, "")), (character) => character.charCodeAt(0));
    const certificationRequest = expectTag(readElement(bytes, 0, bytes.length), sequenceTag);
    const [requestInfo] = childrenOf(bytes, certificationRequest);
    const [version, subject, subjectPublicKeyInfo, attributes] = childrenOf(bytes, expectTag(requestInfo, sequenceTag));

    expectTag(version, integerTag);

    const info: CertificateRequestInfo = {
      subject: [],
      organizations: [],
      dnsNames: [],
      ipAddresses: [],
      emailAddresses: [],
      uris: [],
    };

    readSubject(bytes, subject, info);
    info.publicKey = readPublicKey(bytes, subjectPublicKeyInfo);

    if (attributes?.tag === attributesTag) {
      readAttributes(bytes, attributes, info);
    }

    return info;
  } catch {
    // Not base64, not DER, or not a PKCS#10 request
    return undefined;
  }
}
