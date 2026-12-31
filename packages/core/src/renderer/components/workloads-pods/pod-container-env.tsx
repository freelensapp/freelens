/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./pod-container-env.scss";

import { configMapApiInjectable, secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { cpuUnitsToNumber, isDefined, metricUnitsToNumber, object, unitsToBytes } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { ceil, get, last, round, sortBy, toPath, uniq } from "es-toolkit/compat";
import { observer } from "mobx-react";
import React, { useEffect, useState } from "react";
import { DrawerItem } from "../drawer";
import { SecretKey } from "./secret-key";

import type { ConfigMapApi, SecretApi } from "@freelensapp/kube-api";
import type { ConfigMap, Container, KubeObject, Pod, ResourceRequirements, Secret } from "@freelensapp/kube-object";

export interface ContainerEnvironmentProps {
  pod: Pod;
  container: Container;
  namespace: string;
}

interface Dependencies {
  configMapApi: ConfigMapApi;
  secretApi: SecretApi;
}

function resolvePodRef(pod: Pod, ref: string) {
  const value = get(pod, ref);
  if (Array.isArray(value) && value.every((v) => typeof v === "string" || typeof v === "number")) {
    return value.join(",");
  }
  if (Array.isArray(value) && value.every((v) => typeof v === "object" && v.ip !== undefined)) {
    return value.map((v) => v.ip).join(",");
  }
  if (typeof value === "string" || typeof value === "number") {
    return value;
  }
  return null;
}

function resolveResourcesRef(requirements: ResourceRequirements, ref: string) {
  const path = toPath(ref);
  const name = last(path);
  const value = get(requirements, path);

  if (!name || (typeof value !== "string" && typeof value !== "number")) return NaN;

  if (name.includes("memory") || name.includes("storage")) {
    return unitsToBytes(String(value));
  }

  if (name.includes("cpu")) {
    return ceil(cpuUnitsToNumber(String(value)) ?? 0);
  }

  return metricUnitsToNumber(String(value));
}

/**
 * Reads the named objects each time the environment of a pod is opened. The
 * stores do not fit: `load` of a store returns the first object it read under a
 * name for as long as the cluster is connected, and no watch updates it unless
 * the list of the resource is open.
 */
function useCurrentObjects<K extends KubeObject>(
  api: { get(params: { name: string; namespace: string }): Promise<K | null> },
  names: string[],
  namespace: string,
  podId: string,
): ReadonlyMap<string, K> {
  const [objects, setObjects] = useState<ReadonlyMap<string, K>>(new Map());
  // A watch event replaces the pod, and with it the arrays of its spec: compare the names by value.
  const joinedNames = uniq(names).join();

  useEffect(() => {
    let obsolete = false;

    for (const name of joinedNames.split(",").filter(Boolean)) {
      api.get({ name, namespace }).then(
        (object) => {
          if (object && !obsolete) {
            setObjects((previous) => new Map(previous).set(name, object));
          }
        },
        () => {
          // The object is gone or may not be read: its variables stay unresolved.
        },
      );
    }

    return () => {
      obsolete = true;
      setObjects(new Map());
    };
  }, [api, joinedNames, namespace, podId]);

  return objects;
}

const NonInjectedContainerEnvironment = observer((props: Dependencies & ContainerEnvironmentProps) => {
  const {
    pod,
    container,
    container: { env, envFrom = [] },
    namespace,
    configMapApi,
    secretApi,
  } = props;

  const configMaps = useCurrentObjects<ConfigMap>(
    configMapApi,
    [
      ...(env ?? []).map(({ valueFrom }) => valueFrom?.configMapKeyRef?.name),
      ...envFrom.map(({ configMapRef }) => configMapRef?.name),
    ].filter(isDefined),
    namespace,
    pod.getId(),
  );
  const secrets = useCurrentObjects<Secret>(
    secretApi,
    envFrom.map(({ secretRef }) => secretRef?.name).filter(isDefined),
    namespace,
    pod.getId(),
  );

  const renderEnv = () => {
    const orderedEnv = sortBy(env, "name");

    return orderedEnv.map((variable) => {
      const { name, value, valueFrom } = variable;
      let secretValue: React.JSX.Element | string | number | null = null;

      if (value) {
        secretValue = value;
      } else if (valueFrom) {
        const { fieldRef, secretKeyRef, configMapKeyRef, resourceFieldRef } = valueFrom;

        if (fieldRef) {
          const { fieldPath } = fieldRef;

          const value = resolvePodRef(pod, fieldPath);
          if (value !== null) {
            secretValue = value;
          } else {
            secretValue = `fieldRef(${fieldPath})`;
          }
        } else if (resourceFieldRef) {
          const { containerName, resource, divisor } = resourceFieldRef;
          const resourceContainer = containerName
            ? pod.getAllContainers().find((c) => c.name === containerName)
            : container;
          if (resourceContainer && resourceContainer.resources) {
            secretValue = round(resolveResourcesRef(resourceContainer.resources, resource) / (Number(divisor) || 1));
          }
          if (!secretValue) {
            let divisorInfo = "";
            if (Number(divisor) > 1) {
              divisorInfo = ` / ${divisor}`;
            }
            if (containerName) {
              secretValue = `resourceFieldRef(${containerName}: ${resource}${divisorInfo}))`;
            } else {
              secretValue = `resourceFieldRef(${resource}${divisorInfo}))`;
            }
          }
        } else if (secretKeyRef?.name) {
          secretValue = (
            <SecretKey
              // the revealed value belongs to this pod: a new pod gets a fresh, hidden secret
              key={`${pod.getId()}/${secretKeyRef.name}/${secretKeyRef.key}`}
              reference={{
                ...secretKeyRef,
                name: secretKeyRef.name,
              }}
              namespace={namespace}
            />
          );
        } else if (configMapKeyRef?.name) {
          const { name, key } = configMapKeyRef;
          const configMap = configMaps.get(name);
          if (configMap && configMap.data[key] !== undefined) {
            secretValue = configMap.data[key];
          } else {
            secretValue = `configMapKeyRef(${name})[${key}])`;
          }
        }
      }

      return (
        <div className="variable" key={name}>
          <span className="var-name">{name}</span>
          {` : `}
          {secretValue}
        </div>
      );
    });
  };

  const renderEnvFrom = () =>
    envFrom.flatMap(({ configMapRef, secretRef, prefix }) => {
      if (configMapRef?.name) {
        return renderEnvFromConfigMap(configMapRef.name, prefix);
      }

      if (secretRef?.name) {
        return renderEnvFromSecret(secretRef.name, prefix);
      }

      return null;
    });

  const renderEnvFromConfigMap = (configMapName: string, prefix: string | undefined) => {
    const configMap = configMaps.get(configMapName);

    if (!configMap) return null;

    return object.entries(configMap.data).map(([name, value]) => (
      <div className="variable" key={name}>
        <span className="var-name">
          {prefix}
          {name}
        </span>
        {` : `}
        {value}
      </div>
    ));
  };

  const renderEnvFromSecret = (secretName: string, prefix: string | undefined) => {
    const secret = secrets.get(secretName);

    if (!secret) return null;

    return Object.keys(secret.data).map((key) => (
      <div className="variable" key={key}>
        <span className="var-name">
          {prefix}
          {key}
        </span>
        {` : `}
        <SecretKey
          key={`${pod.getId()}/${secret.getName()}/${key}`}
          reference={{
            name: secret.getName(),
            key,
          }}
          namespace={namespace}
        />
      </div>
    ));
  };

  return (
    <DrawerItem name="Environment" className="ContainerEnvironment">
      {env && renderEnv()}
      {envFrom && renderEnvFrom()}
    </DrawerItem>
  );
});

export const ContainerEnvironment = withInjectables<Dependencies, ContainerEnvironmentProps>(
  NonInjectedContainerEnvironment,
  {
    getProps: (di, props) => ({
      ...props,
      configMapApi: di.inject(configMapApiInjectable),
      secretApi: di.inject(secretApiInjectable),
    }),
  },
);
