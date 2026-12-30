/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ResourceMapKindRef } from "./types";

export const groupOf = (apiVersion: string) => (apiVersion.includes("/") ? apiVersion.split("/")[0] : "");

/**
 * Tells kinds apart by their group too, as a Service of Knative is not one of Kubernetes. The version is not part of
 * it, as one object is served in every version of its kind.
 */
export const kindKeyOf = ({ kind, apiVersion }: ResourceMapKindRef) => `${groupOf(apiVersion)}/${kind}`;
