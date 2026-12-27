/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ResourceMapExpectations, ResourceMapKindRef } from "../types";

interface IngressBackend {
  readonly service?: object;
  readonly resource?: object;
}

interface IngressSpec {
  readonly defaultBackend?: IngressBackend;
  readonly rules?: readonly { readonly http?: { readonly paths?: readonly { readonly backend?: IngressBackend }[] } }[];
}

interface ServiceSpec {
  readonly type?: string;
  readonly selector?: Readonly<Record<string, string>>;
}

const service: ResourceMapKindRef = { kind: "Service", apiVersion: "v1" };

/** The pods, and the workloads of those that are not there now. */
const behindService: ResourceMapKindRef[] = [
  { kind: "Pod", apiVersion: "v1" },
  { kind: "Deployment", apiVersion: "apps/v1" },
  { kind: "StatefulSet", apiVersion: "apps/v1" },
  { kind: "DaemonSet", apiVersion: "apps/v1" },
];

export const expectsOfIngress = ({ spec }: { spec?: IngressSpec }): ResourceMapExpectations => {
  const backends = [
    spec?.defaultBackend,
    ...(spec?.rules ?? []).flatMap(({ http }) => (http?.paths ?? []).map(({ backend }) => backend)),
  ];

  // A resource, such as a bucket, can be of any kind.
  return backends.some((backend) => backend?.resource) ? {} : { after: { what: "Service", kinds: [service] } };
};

/** Without a selector, something else keeps the endpoints, and an ExternalName is only a name of the DNS. */
export const expectsOfService = ({ spec }: { spec?: ServiceSpec }): ResourceMapExpectations =>
  spec?.type !== "ExternalName" && Object.keys(spec?.selector ?? {}).length > 0
    ? { after: { what: "pods", kinds: behindService } }
    : {};
