/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

interface Named {
  readonly name?: string;
  /** The pod starts without it. */
  readonly optional?: boolean;
}

/** The fields of the sources of a volume that name a Secret, such as those of a CSI driver or of an Azure file share. */
interface VolumeSource {
  readonly secretName?: string;
  readonly secretRef?: Named;
  readonly nodePublishSecretRef?: Named;
  readonly optional?: boolean;
}

interface Container {
  readonly env?: readonly {
    readonly valueFrom?: { readonly configMapKeyRef?: Named; readonly secretKeyRef?: Named };
  }[];
  readonly envFrom?: readonly { readonly configMapRef?: Named; readonly secretRef?: Named }[];
}

export interface PodSpec {
  readonly serviceAccountName?: string;
  readonly imagePullSecrets?: readonly Named[];
  readonly volumes?: readonly {
    readonly configMap?: Named;
    readonly secret?: VolumeSource;
    readonly csi?: VolumeSource;
    readonly azureFile?: VolumeSource;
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

export interface PodReference {
  readonly kind: string;
  readonly name: string;
  /** The pod starts without the object, whichever of its references is looked at. */
  readonly isOptional: boolean;
}

/** The ConfigMaps, the Secrets and the claims that a pod spec names, each once. */
export const referencesOf = (spec: PodSpec): PodReference[] => {
  const found = new Map<string, PodReference>();
  const add = (kind: string, name: string | undefined, optional = false) => {
    const key = `${kind}/${name}`;

    if (name) found.set(key, { kind, name, isOptional: optional && found.get(key)?.isOptional !== false });
  };
  const addNamed = (kind: string, named: Named | undefined) => add(kind, named?.name, named?.optional);

  for (const secret of spec.imagePullSecrets ?? []) addNamed("Secret", secret);

  for (const volume of spec.volumes ?? []) {
    addNamed("ConfigMap", volume.configMap);
    add("PersistentVolumeClaim", volume.persistentVolumeClaim?.claimName);

    // A volume has its name and one source, of a kind that it does not tell otherwise.
    for (const source of Object.values(volume) as (VolumeSource | undefined)[]) {
      add("Secret", source?.secretName, source?.optional);
      addNamed("Secret", source?.secretRef);
      addNamed("Secret", source?.nodePublishSecretRef);
    }

    for (const source of volume.projected?.sources ?? []) {
      addNamed("ConfigMap", source.configMap);
      addNamed("Secret", source.secret);
    }
  }

  for (const container of [...(spec.initContainers ?? []), ...(spec.containers ?? [])]) {
    for (const { valueFrom } of container.env ?? []) {
      addNamed("ConfigMap", valueFrom?.configMapKeyRef);
      addNamed("Secret", valueFrom?.secretKeyRef);
    }

    for (const { configMapRef, secretRef } of container.envFrom ?? []) {
      addNamed("ConfigMap", configMapRef);
      addNamed("Secret", secretRef);
    }
  }

  return [...found.values()];
};
