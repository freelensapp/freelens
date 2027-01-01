/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// NOTE: this file is not currently exported as part of `Common`, but should be.
//       It is here to consolidate the common parts which are exported to `Main`
//       and to `Renderer`

import {
  DeploymentApi as InternalDeploymentApi,
  IngressApi as InternalIngressApi,
  KubeApi as InternalKubeApi,
  NodeApi,
  PersistentVolumeClaimApi,
  PodApi,
} from "@freelensapp/kube-api";
import { maybeKubeApiInjectable, storesAndApisCanBeCreatedInjectionToken } from "@freelensapp/kube-api-specifics";
import { KubeJsonApiDataFor, KubeObject, KubeObjectMetadata } from "@freelensapp/kube-object";
import {
  logDebugInjectionToken,
  logErrorInjectionToken,
  loggerInjectionToken,
  logInfoInjectionToken,
  logWarningInjectionToken,
} from "@freelensapp/logger";
import createResourceStackInjectable from "../../common/k8s/create-resource-stack.injectable";
import apiManagerInjectable from "../../common/k8s-api/api-manager/manager.injectable";
import createKubeApiForClusterInjectable from "../../common/k8s-api/create-kube-api-for-cluster.injectable";
import createKubeJsonApiInjectable from "../../common/k8s-api/create-kube-json-api.injectable";
import createKubeJsonApiForClusterInjectable from "../../common/k8s-api/create-kube-json-api-for-cluster.injectable";
import { KubeObjectStore as InternalKubeObjectStore } from "../../common/k8s-api/kube-object.store";
import clusterFrameContextForNamespacedResourcesInjectable from "../../renderer/cluster-frame-context/for-namespaced-resources.injectable";
import getPodsByOwnerIdInjectable from "../../renderer/components/workloads-pods/get-pods-by-owner-id.injectable";
import watchReconnectInjectable from "../../renderer/k8s/watch-reconnect/watch-reconnect.injectable";
import {
  asLazyInjectedForExtensionApi,
  asLazyInjectedFunctionForExtensionApi,
  getDiForExtensionApi,
} from "../extension-api-di";

import type { FetchRequestInit, JsonApiConfig } from "@freelensapp/json-api";
import type {
  DerivedKubeApiOptions,
  KubeJsonApi as InternalKubeJsonApi,
  KubeApiDependencies,
  KubeApiOptions,
} from "@freelensapp/kube-api";

import type { KubeApiDataFrom, KubeObjectStoreOptions } from "../../common/k8s-api/kube-object.store";

export const apiManager = asLazyInjectedForExtensionApi(apiManagerInjectable);
export const forCluster = asLazyInjectedFunctionForExtensionApi(createKubeApiForClusterInjectable);
export const createResourceStack = asLazyInjectedFunctionForExtensionApi(createResourceStackInjectable);
export const getPodsByOwnerId = asLazyInjectedFunctionForExtensionApi(getPodsByOwnerIdInjectable);

const getKubeApiDeps = (): KubeApiDependencies => {
  const di = getDiForExtensionApi();

  return {
    logDebug: di.inject(logDebugInjectionToken),
    logError: di.inject(logErrorInjectionToken),
    logInfo: di.inject(logInfoInjectionToken),
    logWarn: di.inject(logWarningInjectionToken),
    maybeKubeApi: di.inject(maybeKubeApiInjectable),
  };
};

export interface ExternalKubeApiOptions {
  /**
   * If `true` then on creation of the `KubeApi`instance a call to `apiManager.registerApi` will be
   * made. This is `true` by default to maintain backwards compatibility.
   *
   * Setting this to `false` might make `KubeObject`'s details drawer stop working.
   *
   * @default true
   */
  autoRegister?: boolean;
}

// NOTE: this is done to preserve `instanceOf` behaviour
function KubeApiCstr<
  Object extends KubeObject = KubeObject,
  Data extends KubeJsonApiDataFor<Object> = KubeJsonApiDataFor<Object>,
>({ autoRegister = true, ...opts }: KubeApiOptions<Object, Data> & ExternalKubeApiOptions) {
  const api = new InternalKubeApi(getKubeApiDeps(), opts);

  const di = getDiForExtensionApi();
  const storesAndApisCanBeCreated = di.inject(storesAndApisCanBeCreatedInjectionToken);

  if (storesAndApisCanBeCreated && autoRegister) {
    apiManager.registerApi(api);
  }

  return api;
}

type ExternalKubeApi<
  Object extends KubeObject = KubeObject,
  Data extends KubeJsonApiDataFor<Object> = KubeJsonApiDataFor<Object>,
> = InternalKubeApi<Object, Data>;

const ExternalKubeApi = KubeApiCstr as unknown as new <
  Object extends KubeObject = KubeObject,
  Data extends KubeJsonApiDataFor<Object> = KubeJsonApiDataFor<Object>,
>(
  opts: KubeApiOptions<Object, Data> & ExternalKubeApiOptions,
) => InternalKubeApi<Object, Data>;

export { getStatusCode } from "@freelensapp/json-api";
export { createKubeApiURL, parseKubeApi } from "@freelensapp/kube-api";
// The whole of `@freelensapp/kube-object` is part of the API surface. The
// package is private in v2 and is inlined into the bundled declaration, so a
// type it declares is unreachable by any means unless this namespace re-exports
// it — see C1 and C5 of `docs/extensions/api.md`.
export * from "@freelensapp/kube-object";
// Deliberate v1-compatibility aliases, on top of the star export above.
export {
  type Container as IPodContainer,
  Endpoints as Endpoint,
  type PodContainerStatus as IPodContainerStatus,
  type SecretReference as ISecretRef,
} from "@freelensapp/kube-object";
// `KubeObjectStatus` is the one name that collides, and the two are genuinely
// different types. The extension-facing status-registration type below keeps the
// bare name, because v1 extensions already register status providers against it;
// being an explicit re-export it shadows the `export *` above, so `Main` and
// `Renderer` agree on what `KubeObjectStatus` is. The `@freelensapp/kube-object`
// one — the base Kubernetes status shape `{ conditions?: BaseKubeObjectCondition[] }`
// that `DeploymentStatus`, `JobStatus` and the other resource statuses extend —
// is renamed rather than left out: an exclusion would be a hole that nothing
// announces, while a rename shows up in the declaration and in the API report.
export { type KubeObjectStatus, KubeObjectStatusLevel } from "../../common/k8s-api/kube-object-status";

// The option and descriptor types that already appear in the signatures above
// and below: `KubeApi` takes `KubeApiOptions`, every derived `*Api` takes
// `DerivedKubeApiOptions`, and the request methods take the rest. They were
// callable but not nameable, so an author could pass an inline object literal
// and rely on contextual typing, but could not type a variable holding one.
export type {
  DeleteOptions,
  DerivedKubeApiOptions,
  IKubeWatchEvent,
  KubeApiListOptions,
  KubeApiOptions,
  KubeApiQueryParams,
  PropagationPolicy,
  ResourceDescriptor,
} from "@freelensapp/kube-api";
export type { KubeObjectStatus as BaseKubeObjectStatus } from "@freelensapp/kube-object";

export type { CreateKubeApiForLocalClusterConfig as ILocalKubeApiConfig } from "../../common/k8s-api/create-kube-api-for-cluster.injectable";

function KubeJsonApiCstr(config: JsonApiConfig, reqInit?: FetchRequestInit) {
  const di = getDiForExtensionApi();
  const createKubeJsonApi = di.inject(createKubeJsonApiInjectable);

  return createKubeJsonApi(config, reqInit);
}

type ExternalKubeJsonApi = InternalKubeJsonApi;

const ExternalKubeJsonApi = Object.assign(
  KubeJsonApiCstr as unknown as new (
    config: JsonApiConfig,
    reqInit?: FetchRequestInit,
  ) => InternalKubeJsonApi,
  {
    forCluster: asLazyInjectedFunctionForExtensionApi(createKubeJsonApiForClusterInjectable),
  },
);

export abstract class KubeObjectStore<
  K extends KubeObject = KubeObject,
  A extends InternalKubeApi<K, D> = InternalKubeApi<K, KubeJsonApiDataFor<K>>,
  D extends KubeJsonApiDataFor<K> = KubeApiDataFrom<K, A>,
> extends InternalKubeObjectStore<K, A, D> {
  get context() {
    return this.dependencies.context;
  }

  constructor(api: A, opts?: KubeObjectStoreOptions);
  constructor(api?: A, opts?: KubeObjectStoreOptions) {
    const di = getDiForExtensionApi();

    super(
      {
        context: di.inject(clusterFrameContextForNamespacedResourcesInjectable),
        watchReconnect: di.inject(watchReconnectInjectable),
        logger: di.inject(loggerInjectionToken),
      },
      api!,
      opts,
    );
  }
}

export type {
  JsonPatch,
  KubeObjectStoreLoadAllParams,
  KubeObjectStoreLoadingParams,
  KubeObjectStoreOptions,
  KubeObjectStoreSubscribeParams,
} from "../../common/k8s-api/kube-object.store";

// NOTE: these *Constructor functions MUST be `function` to work with `new X()`
function PodsApiConstructor(opts?: DerivedKubeApiOptions) {
  return new PodApi(getKubeApiDeps(), opts);
}

type ExternalPodsApi = PodApi;
const ExternalPodsApi = PodsApiConstructor as unknown as new (opts?: DerivedKubeApiOptions) => PodApi;

function NodesApiConstructor(opts?: DerivedKubeApiOptions) {
  return new NodeApi(getKubeApiDeps(), opts);
}

type ExternalNodesApi = NodeApi;
const ExternalNodesApi = NodesApiConstructor as unknown as new (opts?: DerivedKubeApiOptions) => NodeApi;

function DeploymentApiConstructor(opts?: DerivedKubeApiOptions) {
  return new InternalDeploymentApi(getKubeApiDeps(), opts);
}

type ExternalDeploymentApi = InternalDeploymentApi;
const ExternalDeploymentApi = DeploymentApiConstructor as unknown as new (
  opts?: DerivedKubeApiOptions,
) => InternalDeploymentApi;

function IngressApiConstructor(opts?: DerivedKubeApiOptions) {
  return new InternalIngressApi(getKubeApiDeps(), opts);
}

type ExternalIngressApi = InternalIngressApi;
const ExternalIngressApi = IngressApiConstructor as unknown as new (opts?: DerivedKubeApiOptions) => InternalIngressApi;

function PersistentVolumeClaimsApiConstructor(opts?: DerivedKubeApiOptions) {
  return new PersistentVolumeClaimApi(getKubeApiDeps(), opts);
}

type ExternalPersistentVolumeClaimsApi = PersistentVolumeClaimApi;
const ExternalPersistentVolumeClaimsApi = PersistentVolumeClaimsApiConstructor as unknown as new (
  opts?: DerivedKubeApiOptions,
) => PersistentVolumeClaimApi;

/**
 * The `KubeObject` that can be used in extensions with additional property to
 * get CRD metainfo and the API and Store objects.
 *
 * The `declare` lines narrow the instance `kind` and `apiVersion` to the
 * literals of the static `kind` and `crd.apiVersions` (a union of literals for
 * a class that serves several versions), so that `Renderer.K8sApi.detailsFor`
 * and `menuItemFor` tell this class apart from another version of the same
 * kind. `declare` emits nothing, so they change no runtime behaviour.
 *
 * @example
 *
 * ```ts
 * import { Renderer } from "@freelensapp/extensions";
 *
 * class Example extends Renderer.K8sApi.LensExtensionKubeObject {
 *   declare kind: "Example";
 *   declare apiVersion: "example.com/v1";
 *
 *   static readonly kind = "Example";
 *   static readonly namespaced = true;
 *   static readonly apiBase = "/apis/example.com/v1/examples";
 *   static readonly crd = {
 *     apiVersions: ["example.com/v1"],
 *     plural: "examples",
 *     singular: "example",
 *   };
 * }
 * ```
 */
export class LensExtensionKubeObject<
  Metadata extends KubeObjectMetadata = KubeObjectMetadata,
  Status = unknown,
  Spec = unknown,
> extends KubeObject<Metadata, Status, Spec> {
  /** Metadata about this CRD object */
  static readonly crd?: LensExtensionKubeObjectCRD;

  /**
   * Returns `KubeApi` object for this kind of resource or throws an error.
   *
   * @example
   *
   * ```ts
   * // `Example` as declared in the example of `LensExtensionKubeObject`
   * const api = Example.getApi<Example>();
   * const url = api.formatUrlForNotListing({ name: "foo" });
   * ```
   */
  static getApi<K extends KubeObject<any, any, any>, Api extends ExternalKubeApi<K> = ExternalKubeApi<K>>(): Api {
    if (!this.crd) {
      throw new Error(`API for ${this.name} is not for CRD and misses metainfo. Extension won't work correctly.`);
    }
    if (this.kind) {
      for (let apiVersion of this.crd.apiVersions) {
        const api = apiManager.getApiByKind(this.kind, apiVersion);
        if (api) return api as unknown as Api;
      }
    }
    throw new Error(`API for ${this.name} is not registered. Extension won't work correctly.`);
  }

  /**
   * Returns `KubeObjectStore` object for this kind of resource or throws and
   * error.
   *
   * @example
   *
   * ```ts
   * // `Example` as declared in the example of `LensExtensionKubeObject`
   * const store = Example.getStore<Example>();
   * await store.loadAll({ namespaces: ["default"] });
   * ```
   */
  static getStore<
    K extends KubeObject<any, any, any>,
    Store extends KubeObjectStore<any, any, any> = KubeObjectStore<K, any, any>,
  >(): Store {
    const api = this.getApi();
    if (api) {
      const store = apiManager.getStore(api);
      if (store) return store as Store;
    }
    throw new Error(`Store for ${this.name} is not registered. Extension won't work correctly.`);
  }
}

export interface LensExtensionKubeObjectCRD {
  apiVersions: string[];
  plural: string;
  singular: string;
  shortNames?: string[];
}

// The type-and-value pairs above are declared under an `External` local name and
// exported under the public one. A member whose exported name differs from its
// local one reaches the bundled declaration as it is, with both meanings,
// whereas a bundler that builds a helper per namespace member can keep only the
// last declaration of a name: the `const`, which stays callable but is not
// nameable. The fixture extension's `contract-types.ts` names each of them as a
// type.
export {
  ExternalDeploymentApi as DeploymentApi,
  ExternalIngressApi as IngressApi,
  ExternalKubeApi as KubeApi,
  ExternalKubeJsonApi as KubeJsonApi,
  ExternalNodesApi as NodesApi,
  ExternalPersistentVolumeClaimsApi as PersistentVolumeClaimsApi,
  ExternalPodsApi as PodsApi,
};
