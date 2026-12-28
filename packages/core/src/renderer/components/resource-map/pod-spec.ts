/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

interface Named {
  readonly name?: string;
}

interface Container {
  readonly env?: readonly {
    readonly valueFrom?: { readonly configMapKeyRef?: Named; readonly secretKeyRef?: Named };
  }[];
  readonly envFrom?: readonly { readonly configMapRef?: Named; readonly secretRef?: Named }[];
}

export interface PodSpec {
  readonly serviceAccountName?: string;
  readonly volumes?: readonly {
    readonly configMap?: Named;
    readonly secret?: { readonly secretName?: string };
    readonly persistentVolumeClaim?: { readonly claimName?: string };
    readonly projected?: {
      readonly sources?: readonly { readonly configMap?: Named; readonly secret?: Named }[];
    };
  }[];
  readonly containers?: readonly Container[];
  readonly initContainers?: readonly Container[];
}

/** The spec of the pods that an object is or makes, if any. */
export const podSpecOf = (object: KubeObject): PodSpec | undefined => {
  const spec = object.spec as
    | { template?: { spec?: PodSpec }; jobTemplate?: { spec?: { template?: { spec?: PodSpec } } } }
    | undefined;

  switch (object.kind) {
    case "Pod":
      return object.spec as PodSpec | undefined;
    case "CronJob":
      return spec?.jobTemplate?.spec?.template?.spec;
    default:
      return spec?.template?.spec;
  }
};

/** The ConfigMaps, the Secrets and the claims that a pod spec names, each once. */
export const referencesOf = (spec: PodSpec): { kind: string; name: string }[] => {
  const found = new Map<string, { kind: string; name: string }>();
  const add = (kind: string, name: string | undefined) => {
    if (name) found.set(`${kind}/${name}`, { kind, name });
  };

  for (const volume of spec.volumes ?? []) {
    add("ConfigMap", volume.configMap?.name);
    add("Secret", volume.secret?.secretName);
    add("PersistentVolumeClaim", volume.persistentVolumeClaim?.claimName);

    for (const source of volume.projected?.sources ?? []) {
      add("ConfigMap", source.configMap?.name);
      add("Secret", source.secret?.name);
    }
  }

  for (const container of [...(spec.initContainers ?? []), ...(spec.containers ?? [])]) {
    for (const { valueFrom } of container.env ?? []) {
      add("ConfigMap", valueFrom?.configMapKeyRef?.name);
      add("Secret", valueFrom?.secretKeyRef?.name);
    }

    for (const { configMapRef, secretRef } of container.envFrom ?? []) {
      add("ConfigMap", configMapRef?.name);
      add("Secret", secretRef?.name);
    }
  }

  return [...found.values()];
};
