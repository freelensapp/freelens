/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The message of an error, which the renderer throws again, as the error it
 * got before the work moved to main.
 */
export const messageOfError = (error: unknown) => (error instanceof Error ? error.message : String(error));
