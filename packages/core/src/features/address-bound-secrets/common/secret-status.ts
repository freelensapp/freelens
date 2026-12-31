/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/** What main tells the renderer about a secret. The secret itself is never a part of it. */
export interface SecretStatus {
  /** Whether the system has a secret store to encrypt with. Without one, no new secret can be stored. */
  isAvailable: boolean;
  /** Whether a secret is stored for the address. */
  isStored: boolean;
}

/** The status after an operation, or why the operation failed. */
export type SecretResponse = ({ status: "fulfilled" } & SecretStatus) | { status: "rejected"; message: string };
