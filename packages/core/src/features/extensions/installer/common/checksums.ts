/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * How much of the tarball digest goes into the install path. Eight hex
 * characters are enough because the digest only has to distinguish builds of
 * the same name and version, and it is not a security boundary.
 */
export const shortDigestLength = 8;

/**
 * The algorithms of a Subresource Integrity string we can check, with the name
 * Web Crypto knows each by.
 */
const webCryptoNames = {
  sha1: "SHA-1",
  sha256: "SHA-256",
  sha384: "SHA-384",
  sha512: "SHA-512",
} as const;

export type SupportedAlgorithm = keyof typeof webCryptoNames;

export interface ChecksumMismatch {
  algorithm: string;
  expected: string;
  actual: string;
}

/**
 * The digest of the bytes, with Web Crypto rather than `node:crypto`, so that
 * the renderer, which holds the bytes of a download, computes it without Node.
 */
async function digestOf(algorithm: SupportedAlgorithm, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await globalThis.crypto.subtle.digest(webCryptoNames[algorithm], data as Uint8Array<ArrayBuffer>),
  );
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  return globalThis.btoa(String.fromCharCode(...bytes));
}

/**
 * The identity of an installed build: sha256 over the archive bytes, not over
 * the extracted tree, whose hash depends on extraction order and filesystem.
 */
export async function computeTarballDigest(data: Uint8Array): Promise<string> {
  return toHex(await digestOf("sha256", data));
}

export function shortenDigest(digest: string): string {
  return digest.slice(0, shortDigestLength);
}

function isSupportedAlgorithm(algorithm: string): algorithm is SupportedAlgorithm {
  return Object.hasOwn(webCryptoNames, algorithm);
}

/**
 * Verify a tarball against a Subresource Integrity string of the form npm
 * records in `dist.integrity`, e.g. `sha512-<base64>`.
 *
 * Resolves to `undefined` when the data matches, and to the mismatch otherwise.
 * Rejects only when the string is not something we know how to check, which is
 * a different failure: an unverifiable download rather than a corrupt one.
 */
export async function verifySubresourceIntegrity(
  data: Uint8Array,
  integrity: string,
): Promise<ChecksumMismatch | undefined> {
  const separatorIndex = integrity.indexOf("-");

  if (separatorIndex < 0) {
    throw new Error(`malformed integrity string "${integrity}"`);
  }

  const algorithm = integrity.slice(0, separatorIndex);
  const expected = integrity.slice(separatorIndex + 1);

  if (!isSupportedAlgorithm(algorithm)) {
    throw new Error(`unsupported integrity algorithm "${algorithm}"`);
  }

  const actual = toBase64(await digestOf(algorithm, data));

  return actual === expected ? undefined : { algorithm, expected, actual };
}

/**
 * Verify a tarball against a hex sha256 digest, as carried by a `.tgz.sha256`
 * sidecar.
 */
export async function verifySha256(data: Uint8Array, expected: string): Promise<ChecksumMismatch | undefined> {
  const actual = await computeTarballDigest(data);
  const wanted = expected.toLowerCase();

  return actual === wanted ? undefined : { algorithm: "sha256", expected: wanted, actual };
}

/**
 * What the source of a tarball vouched for.
 *
 * A registry answers with npm's `dist.integrity`; a URL or a local file can
 * carry a `.tgz.sha256` sidecar beside it. Both establish transfer integrity
 * only: a checksum served by the same host as the tarball says nothing about
 * authenticity, since whoever can rewrite one can rewrite the other.
 *
 * The signed list of the marketplace gives a `sha256` from elsewhere, and with
 * `provenance` says that the build provenance of the tarball with that digest
 * was attested for the repository of the extension, as its CI verified.
 */
export type InstallChecksum =
  | { kind: "integrity"; value: string }
  | { kind: "sha256"; value: string; provenance?: boolean };

export function verifyInstallChecksum(
  data: Uint8Array,
  checksum: InstallChecksum,
): Promise<ChecksumMismatch | undefined> {
  return checksum.kind === "integrity"
    ? verifySubresourceIntegrity(data, checksum.value)
    : verifySha256(data, checksum.value);
}

/**
 * What a checksum sidecar adds to the name of the tarball it is about, by URL
 * or beside a file: `my-extension-0.1.0.tgz.sha256`.
 */
export const checksumSidecarSuffix = ".sha256";

const sidecarLinePattern = /^(?<digest>[0-9a-f]{64})(?:[ \t]+\*?(?<name>\S.*?))?$/i;

function fileNameOf(path: string): string {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));

  return separator < 0 ? path : path.slice(separator + 1);
}

/**
 * Read the digest of `fileName` out of a `.sha256` sidecar.
 *
 * Both the `sha256sum(1)` output format (`<hex>  <filename>`) and a bare digest
 * are accepted, since both are in use. A line which names a file only counts for
 * that file: a combined `SHA256SUMS` listing every asset of a release is a
 * common enough convention that taking the first digest in the file would
 * verify the tarball against some other artifact and report a mismatch that
 * is not one.
 *
 * A sidecar with nothing in it for this file is treated as a sidecar we do not
 * have, which installs the extension disabled rather than refusing it.
 */
export function parseChecksumSidecar(contents: string, fileName: string): string | undefined {
  const wanted = fileNameOf(fileName.trim());
  let bareDigest: string | undefined;

  for (const line of contents.split("\n")) {
    const groups = sidecarLinePattern.exec(line.trim())?.groups;

    if (!groups?.digest) {
      continue;
    }

    if (!groups.name) {
      // A digest on its own is about whatever the sidecar sits beside, so it
      // stands unless a named line turns out to be about this file.
      bareDigest ??= groups.digest.toLowerCase();

      continue;
    }

    if (fileNameOf(groups.name) === wanted) {
      return groups.digest.toLowerCase();
    }
  }

  return bareDigest;
}
