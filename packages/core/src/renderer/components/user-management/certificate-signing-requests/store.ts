/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObjectStore } from "../../../../common/k8s-api/kube-object.store";

import type { CertificateSigningRequestApi } from "@freelensapp/kube-api";
import type { CertificateSigningRequest } from "@freelensapp/kube-object";

export class CertificateSigningRequestStore extends KubeObjectStore<
  CertificateSigningRequest,
  CertificateSigningRequestApi
> {}
