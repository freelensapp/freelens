/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isDefined } from "@freelensapp/utilities";
import { KubeObject } from "../kube-object";

import type { RequireExactlyOne } from "@freelensapp/type-fest";

import type {
  Affinity,
  KubeObjectMetadata,
  LabelSelector,
  LocalObjectReference,
  NamespaceScopedMetadata,
  Toleration,
} from "../api-types";
import type {
  Container,
  ContainerWithType,
  EphemeralContainer,
  EphemeralContainerWithType,
  LifecycleHandler,
  ObjectFieldSelector,
  PodSecurityContext,
  Probe,
  ResourceFieldSelector,
  ResourceRequirements,
} from "../types";
import type { PersistentVolumeClaimSpec } from "./persistent-volume-claim";
import type { SecretReference } from "./secret";

// Reference: https://kubernetes.io/docs/reference/generated/kubernetes-api/v1.19/#read-log-pod-v1-core
export interface PodLogsQuery {
  container?: string;
  tailLines?: number;
  timestamps?: boolean;
  sinceTime?: string; // Date.toISOString()-format
  follow?: boolean;
  previous?: boolean;
  limitBytes?: number;
}

/**
 * The human-readable status of a Pod. Warning! This is not the same as Pod.status.phase.
 */
export enum PodStatusPhase {
  TERMINATED = "Terminated",
  FAILED = "Failed",
  PENDING = "Pending",
  RUNNING = "Running",
  SUCCEEDED = "Succeeded",
  EVICTED = "Evicted",
}

export interface ContainerStateRunning {
  startedAt: string;
}

export interface ContainerStateWaiting {
  reason: string;
  message: string;
}

export interface ContainerStateTerminated {
  startedAt: string;
  finishedAt: string;
  exitCode: number;
  reason: string;
  containerID?: string;
  message?: string;
  signal?: number;
}

/**
 * ContainerState holds a possible state of container. Only one of its members
 * may be specified. If none of them is specified, the default one is
 * `ContainerStateWaiting`.
 */
export interface ContainerState {
  running?: ContainerStateRunning;
  waiting?: ContainerStateWaiting;
  terminated?: ContainerStateTerminated;
}

export type ContainerStateValues = Partial<ContainerState[keyof ContainerState]>;

export interface PodContainerStatus {
  name: string;
  state?: ContainerState;
  lastState?: ContainerState;
  ready: boolean;
  restartCount: number;
  image: string;
  imageID: string;
  containerID?: string;
  started?: boolean;
  volumeMounts?: VolumeMountStatus[];

  /**
   * The signal the container is stopped with: the `lifecycle.stopSignal` of its spec, the one of
   * its image, or the default of the container runtime. Requires the `ContainerStopSignals` feature
   * gate.
   */
  stopSignal?: string;

  /**
   * The compute resources the node allocated to the container: the requests of its spec when the
   * Pod was admitted, and again after every resize the node admitted.
   */
  allocatedResources?: Partial<Record<string, string>>;

  /**
   * The requests and limits the container runs with. They differ from the ones of the spec while a
   * resize is pending or in progress, and after one the node could not apply.
   */
  resources?: ResourceRequirements;
}

export interface VolumeMountStatus {
  name: string;
  mountPath: string;
  readOnly?: boolean;
  recursiveReadOnly?: "Disabled" | "Enabled";
  volumeStatus?: VolumeStatus;
}

export interface VolumeStatus {
  image?: ImageVolumeStatus;
}

export interface ImageVolumeStatus {
  /**
   * The digest of the image the volume was made from, like the `imageID` of a container.
   */
  imageRef: string;
}

export interface AwsElasticBlockStoreSource {
  volumeID: string;
  fsType: string;
}

export interface AzureDiskSource {
  /**
   * The name of the VHD blob object OR the name of an Azure managed data disk if `kind` is `"Managed"`.
   */
  diskName: string;
  /**
   * The URI of the vhd blob object OR the `resourceID` of an Azure managed data disk if `kind` is `"Managed"`.
   */
  diskURI: string;
  /**
   * Kind of disk
   * @default "Shared"
   */
  kind?: "Shared" | "Dedicated" | "Managed";
  /**
   * Disk caching mode.
   * @default "None"
   */
  cachingMode?: "None" | "ReadOnly" | "ReadWrite";
  /**
   * The filesystem type to mount.
   * @default "ext4"
   */
  fsType?: string;
  /**
   * Whether the filesystem is used as readOnly.
   * @default false
   */
  readonly?: boolean;
}

export interface AzureFileSource {
  /**
   * The name of the secret that contains both Azure storage account name and key.
   */
  secretName: string;
  /**
   * The share name to be used.
   */
  shareName: string;
  /**
   * In case the secret is stored in a different namespace.
   * @default "default"
   */
  secretNamespace?: string;
  /**
   * Whether the filesystem is used as readOnly.
   */
  readOnly: boolean;
}

export interface CephfsSource {
  /**
   * List of Ceph monitors
   */
  monitors: string[];
  /**
   * Used as the mounted root, rather than the full Ceph tree.
   * @default "/"
   */
  path?: string;
  /**
   * The RADOS user name.
   * @default "admin"
   */
  user?: string;
  /**
   * The path to the keyring file.
   * @default "/etc/ceph/user.secret"
   */
  secretFile?: string;
  /**
   * Reference to Ceph authentication secrets. If provided, then the secret overrides `secretFile`
   */
  secretRef?: SecretReference;
  /**
   * Whether the filesystem is used as readOnly.
   *
   * @default false
   */
  readOnly?: boolean;
}

export interface CinderSource {
  volumeID: string;
  fsType: string;
  /**
   * @default false
   */
  readOnly?: boolean;
  secretRef?: SecretReference;
}

export interface ConfigMapSource {
  name: string;
  items: {
    key: string;
    path: string;
  }[];
}

export interface DownwardApiSource {
  items: {
    path: string;
    fieldRef: {
      fieldPath: string;
    };
  }[];
}

export interface EphemeralSource {
  volumeClaimTemplate: {
    /**
     * All the rest of the fields are ignored and rejected during validation
     */
    metadata?: Pick<KubeObjectMetadata, "labels" | "annotations">;
    spec: PersistentVolumeClaimSpec;
  };
}

export interface EmptyDirSource {
  medium?: string;
  sizeLimit?: string;
}

export interface FiberChannelSource {
  /**
   * A list of World Wide Names
   */
  targetWWNs: string[];
  /**
   * Logical Unit number
   */
  lun: number;
  /**
   * The type of filesystem
   * @default "ext4"
   */
  fsType?: string;
  readOnly: boolean;
}

export interface FlockerSource {
  datasetName: string;
}

export interface FlexVolumeSource {
  driver: string;
  fsType?: string;
  secretRef?: LocalObjectReference;
  /**
   * @default false
   */
  readOnly?: boolean;
  options?: Record<string, string>;
}

export interface GcePersistentDiskSource {
  pdName: string;
  fsType: string;
}

export interface GitRepoSource {
  repository: string;
  revision: string;
}

export interface GlusterFsSource {
  /**
   * The name of the Endpoints object that represents a Gluster cluster configuration.
   */
  endpoints: string;
  /**
   * The Glusterfs volume name.
   */
  path: string;
  /**
   * The boolean that sets the mountpoint readOnly or readWrite.
   */
  readOnly: boolean;
}

export interface HostPathSource {
  path: string;
  /**
   * Determines the sorts of checks that will be done
   * @default ""
   */
  type?: "" | "DirectoryOrCreate" | "Directory" | "FileOrCreate" | "File" | "Socket" | "CharDevice" | "BlockDevice";
}

export interface IScsiSource {
  targetPortal: string;
  iqn: string;
  lun: number;
  fsType: string;
  readOnly: boolean;
  chapAuthDiscovery?: boolean;
  chapAuthSession?: boolean;
  secretRef?: SecretReference;
}

export interface LocalSource {
  path: string;
}

export interface NetworkFsSource {
  server: string;
  path: string;
  readOnly?: boolean;
}

export interface PersistentVolumeClaimSource {
  claimName: string;
}

export interface PhotonPersistentDiskSource {
  pdID: string;
  /**
   * @default "ext4"
   */
  fsType?: string;
}

export interface PortworxVolumeSource {
  volumeID: string;
  fsType?: string;
  readOnly?: boolean;
}

export interface KeyToPath {
  key: string;
  path: string;
  mode?: number;
}

export interface ConfigMapProjection {
  name: string;
  items?: KeyToPath[];
  optional?: boolean;
}

export interface DownwardAPIVolumeFile {
  path: string;
  fieldRef?: ObjectFieldSelector;
  resourceFieldRef?: ResourceFieldSelector;
  mode?: number;
}

export interface DownwardAPIProjection {
  items?: DownwardAPIVolumeFile[];
}

export interface SecretProjection {
  name: string;
  items?: KeyToPath[];
  optional?: boolean;
}

export interface ServiceAccountTokenProjection {
  audience?: string;
  expirationSeconds?: number;
  path: string;
}

export interface VolumeProjection {
  secret?: SecretProjection;
  downwardAPI?: DownwardAPIProjection;
  configMap?: ConfigMapProjection;
  serviceAccountToken?: ServiceAccountTokenProjection;
}

export interface ProjectedSource {
  sources?: VolumeProjection[];
  defaultMode?: number;
}

export interface QuobyteSource {
  registry: string;
  volume: string;
  /**
   * @default false
   */
  readOnly?: boolean;
  /**
   * @default "serivceaccount"
   */
  user?: string;
  group?: string;
  tenant?: string;
}

export interface RadosBlockDeviceSource {
  monitors: string[];
  image: string;
  /**
   * @default "ext4"
   */
  fsType?: string;
  /**
   * @default "rbd"
   */
  pool?: string;
  /**
   * @default "admin"
   */
  user?: string;
  /**
   * @default "/etc/ceph/keyring"
   */
  keyring?: string;
  secretRef?: SecretReference;
  /**
   * @default false
   */
  readOnly?: boolean;
}

export interface ScaleIoSource {
  gateway: string;
  system: string;
  secretRef?: LocalObjectReference;
  /**
   * @default false
   */
  sslEnabled?: boolean;
  protectionDomain?: string;
  storagePool?: string;
  /**
   * @default "ThinProvisioned"
   */
  storageMode?: "ThickProvisioned" | "ThinProvisioned";
  volumeName: string;
  /**
   * @default "xfs"
   */
  fsType?: string;
  /**
   * @default false
   */
  readOnly?: boolean;
}

export interface SecretSource {
  secretName: string;
  items?: {
    key: string;
    path: string;
    mode?: number;
  }[];
  defaultMode?: number;
  optional?: boolean;
}

export interface StorageOsSource {
  volumeName: string;
  /**
   * @default Pod.metadata.namespace
   */
  volumeNamespace?: string;
  /**
   * @default "ext4"
   */
  fsType?: string;
  /**
   * @default false
   */
  readOnly?: boolean;
  secretRef?: LocalObjectReference;
}

export interface VsphereVolumeSource {
  volumePath: string;
  /**
   * @default "ext4"
   */
  fsType?: string;
  storagePolicyName?: string;
  storagePolicyID?: string;
}

export interface ImageVolumeSource {
  reference?: string;
  pullPolicy?: "Always" | "Never" | "IfNotPresent";
}

export interface ContainerStorageInterfaceSource {
  driver: string;
  /**
   * @default false
   */
  readOnly?: boolean;
  /**
   * @default "ext4"
   */
  fsType?: string;
  volumeAttributes?: Record<string, string>;
  controllerPublishSecretRef?: SecretReference;
  nodeStageSecretRef?: SecretReference;
  nodePublishSecretRef?: SecretReference;
  controllerExpandSecretRef?: SecretReference;
}

export interface PodVolumeVariants {
  awsElasticBlockStore: AwsElasticBlockStoreSource;
  azureDisk: AzureDiskSource;
  azureFile: AzureFileSource;
  cephfs: CephfsSource;
  cinder: CinderSource;
  configMap: ConfigMapSource;
  csi: ContainerStorageInterfaceSource;
  downwardAPI: DownwardApiSource;
  emptyDir: EmptyDirSource;
  ephemeral: EphemeralSource;
  fc: FiberChannelSource;
  flexVolume: FlexVolumeSource;
  flocker: FlockerSource;
  gcePersistentDisk: GcePersistentDiskSource;
  gitRepo: GitRepoSource;
  glusterfs: GlusterFsSource;
  hostPath: HostPathSource;
  image: ImageVolumeSource;
  iscsi: IScsiSource;
  local: LocalSource;
  nfs: NetworkFsSource;
  persistentVolumeClaim: PersistentVolumeClaimSource;
  photonPersistentDisk: PhotonPersistentDiskSource;
  portworxVolume: PortworxVolumeSource;
  projected: ProjectedSource;
  quobyte: QuobyteSource;
  rbd: RadosBlockDeviceSource;
  scaleIO: ScaleIoSource;
  secret: SecretSource;
  storageos: StorageOsSource;
  vsphereVolume: VsphereVolumeSource;
}

/**
 * The valid kinds of volume
 */
export type PodVolumeKind = keyof PodVolumeVariants;

export type PodSpecVolume = RequireExactlyOne<PodVolumeVariants> & {
  name: string;
};

export interface HostAlias {
  ip: string;
  hostnames: string[];
}

export interface Sysctl {
  name: string;
  value: string;
}

/**
 * What the scheduler does with a Pod that does not satisfy a topology spread constraint.
 */
export type UnsatisfiableConstraintAction = "DoNotSchedule" | "ScheduleAnyway";

/**
 * Whether the scheduler takes the node affinity or the node taints of a Pod into account when it
 * counts the skew of a topology spread constraint.
 */
export type NodeInclusionPolicy = "Honor" | "Ignore";

export interface TopologySpreadConstraint {
  /**
   * The highest difference allowed between the number of matching Pods in any two topology domains.
   */
  maxSkew: number;
  /**
   * The key of the node labels whose values make up the topology domains.
   */
  topologyKey: string;
  whenUnsatisfiable: UnsatisfiableConstraintAction;
  /**
   * The Pods counted in each topology domain.
   */
  labelSelector?: LabelSelector;
  /**
   * The minimum number of eligible domains. Only allowed with `whenUnsatisfiable: DoNotSchedule`.
   */
  minDomains?: number;
  /**
   * @default "Honor"
   */
  nodeAffinityPolicy?: NodeInclusionPolicy;
  /**
   * @default "Ignore"
   */
  nodeTaintsPolicy?: NodeInclusionPolicy;
  /**
   * Keys of the labels of the incoming Pod whose values are added to `labelSelector`.
   */
  matchLabelKeys?: string[];
}

/**
 * A gate that keeps a Pod from being scheduled while it is present.
 */
export interface PodSchedulingGate {
  name: string;
}

export type OSName = "linux" | "windows";

export interface PodOS {
  name: OSName;
}

export interface PodSpec {
  activeDeadlineSeconds?: number;
  affinity?: Affinity;
  automountServiceAccountToken?: boolean;
  containers?: Container[];
  dnsPolicy?: string;
  enableServiceLinks?: boolean;
  ephemeralContainers?: EphemeralContainer[];
  hostAliases?: HostAlias[];
  hostIPC?: boolean;
  hostname?: string;
  hostNetwork?: boolean;
  hostPID?: boolean;
  imagePullSecrets?: LocalObjectReference[];
  initContainers?: Container[];
  nodeName?: string;
  os?: PodOS;
  nodeSelector?: Partial<Record<string, string>>;
  overhead?: Partial<Record<string, string>>;
  preemptionPolicy?: string;
  priority?: number;
  priorityClassName?: string;
  readinessGates?: PodReadinessGate[];
  restartPolicy?: "Always" | "OnFailure" | "Never";
  runtimeClassName?: string;
  schedulerName?: string;
  schedulingGates?: PodSchedulingGate[];
  securityContext?: PodSecurityContext;
  serviceAccount?: string;
  serviceAccountName?: string;
  setHostnameAsFQDN?: boolean;
  shareProcessNamespace?: boolean;
  subdomain?: string;
  terminationGracePeriodSeconds?: number;
  tolerations?: Toleration[];
  topologySpreadConstraints?: TopologySpreadConstraint[];
  volumes?: PodSpecVolume[];
  resources?: ResourceRequirements;
}

export type PodConditionType =
  | "PodScheduled"
  | "Ready"
  | "Initialized"
  | "ContainersReady"
  | "DisruptionTarget"
  | "PodResizePending"
  | "PodResizeInProgress";

export interface PodReadinessGate {
  conditionType: string;
}

export interface PodCondition {
  lastProbeTime?: number;
  lastTransitionTime?: string;
  message?: string;
  reason?: string;
  type: PodConditionType | string;
  status: string;
}

export type PodPhase = "Pending" | "Running" | "Succeeded" | "Failed" | "Unknown";

export interface PodIP {
  ip: string;
}

export interface HostIP {
  ip: string;
}

export interface PodStatus {
  phase: PodPhase;
  conditions: PodCondition[];
  message?: string;
  reason?: string;
  nominatedNodeName?: string;
  hostIP?: string;
  hostIPs?: HostIP[];
  podIP: string;
  podIPs?: PodIP[];
  startTime: string;
  initContainerStatuses?: PodContainerStatus[];
  containerStatuses?: PodContainerStatus[];
  qosClass?: "Guaranteed" | "Burstable" | "BestEffort";
  ephemeralContainerStatuses?: PodContainerStatus[];

  /**
   * The requests the node allocated to the Pod, `spec.overhead` included. With no pod-level
   * resources in the spec, the sum of the requests of the containers.
   */
  allocatedResources?: Partial<Record<string, string>>;

  /**
   * The requests and limits applied at the level of the Pod. With no pod-level resources in the
   * spec, the ones the containers add up to, as the node reports them.
   */
  resources?: ResourceRequirements;
}

export type ContainersType = "containers" | "initContainers" | "ephemeralContainers";

function terminatedReason({ reason, signal, exitCode }: ContainerStateTerminated): string {
  if (reason) {
    return reason;
  }

  return signal ? `Signal:${signal}` : `ExitCode:${exitCode}`;
}

export class Pod extends KubeObject<NamespaceScopedMetadata, PodStatus, PodSpec> {
  static kind = "Pod";

  static namespaced = true;

  static apiBase = "/api/v1/pods";

  getAffinityNumber() {
    return Object.keys(this.getAffinity()).length;
  }

  getInitContainers(): Container[] {
    return this.spec?.initContainers ?? [];
  }

  getInitContainersWithType(): ContainerWithType[] {
    return (this.spec?.initContainers ?? []).map((c) => ({ ...c, type: "initContainers" }));
  }

  getEphemeralContainers(): Container[] {
    return this.spec?.ephemeralContainers ?? [];
  }

  getEphemeralContainersWithType(): EphemeralContainerWithType[] {
    return (this.spec?.ephemeralContainers ?? []).map((c) => ({ ...c, type: "ephemeralContainers" }));
  }

  getContainers(): Container[] {
    return this.spec?.containers ?? [];
  }

  getContainersWithType(): ContainerWithType[] {
    return (this.spec?.containers ?? []).map((c) => ({ ...c, type: "containers" }));
  }

  getAllContainers(): (Container | EphemeralContainer)[] {
    return [...this.getContainers(), ...this.getInitContainers(), ...this.getEphemeralContainers()];
  }

  getAllContainersWithType(): (ContainerWithType | EphemeralContainerWithType)[] {
    return [
      ...this.getContainersWithType(),
      ...this.getInitContainersWithType(),
      ...this.getEphemeralContainersWithType(),
    ];
  }

  getRunningContainers(): (Container | EphemeralContainer)[] {
    const ephemeralContainers = this.getEphemeralContainers();
    const runningContainerNames = new Set(
      this.getContainerStatuses()
        .filter(
          ({ name, lastState, state }) =>
            state?.running && !(ephemeralContainers.find((c) => c.name === name) && lastState?.terminated),
        )
        .map(({ name }) => name),
    );

    return this.getAllContainers().filter(({ name }) => runningContainerNames.has(name));
  }

  getRunningContainersWithType(): (ContainerWithType | EphemeralContainerWithType)[] {
    const ephemeralContainers = this.getEphemeralContainers();
    const runningContainerNames = new Set(
      this.getContainerStatuses()
        .filter(
          ({ name, lastState, state }) =>
            state?.running && !(ephemeralContainers.find((c) => c.name === name) && lastState?.terminated),
        )
        .map(({ name }) => name),
    );

    return this.getAllContainersWithType().filter(({ name }) => runningContainerNames.has(name));
  }

  getContainerStatuses(includeInitContainers = true, includeEphemeralContainers = true): PodContainerStatus[] {
    const { containerStatuses = [], initContainerStatuses = [], ephemeralContainerStatuses = [] } = this.status ?? {};

    let statuses = [...containerStatuses];

    if (includeInitContainers) {
      statuses = statuses.concat(...initContainerStatuses);
    }

    if (includeEphemeralContainers) {
      statuses = statuses.concat(...ephemeralContainerStatuses);
    }

    return statuses;
  }

  getRestartsCount(): number {
    const { containerStatuses = [] } = this.status ?? {};

    return containerStatuses.reduce((totalCount, { restartCount }) => totalCount + restartCount, 0);
  }

  getQosClass() {
    return this.status?.qosClass || "";
  }

  getReason() {
    return this.status?.reason || "";
  }

  getPriorityClassName() {
    return this.spec?.priorityClassName || "";
  }

  getRuntimeClassName() {
    return this.spec?.runtimeClassName || "";
  }

  getServiceAccountName() {
    return this.spec?.serviceAccountName || "";
  }

  getStatus(): PodStatusPhase {
    const phase = this.getStatusPhase();
    const reason = this.getReason();
    const trueConditionTypes = new Set(
      this.getConditions()
        .filter(({ status }) => status === "True")
        .map(({ type }) => type),
    );
    const isInGoodCondition = trueConditionTypes.has("Ready");

    if (reason === PodStatusPhase.EVICTED) {
      return PodStatusPhase.EVICTED;
    }

    if (phase === PodStatusPhase.FAILED) {
      return PodStatusPhase.FAILED;
    }

    if (phase === PodStatusPhase.SUCCEEDED) {
      return PodStatusPhase.SUCCEEDED;
    }

    if (phase === PodStatusPhase.RUNNING && isInGoodCondition) {
      return PodStatusPhase.RUNNING;
    }

    return PodStatusPhase.PENDING;
  }

  /**
   * The pod's status as `kubectl get pods` shows it: the reason an init
   * container has not completed, else the reason a container waits or has
   * terminated, else the pod's phase.
   */
  getStatusMessage(): string {
    if (this.getReason() === PodStatusPhase.EVICTED) {
      return "Evicted";
    }

    if (this.metadata.deletionTimestamp) {
      const containerStatuses = this.getContainerStatuses?.() || [];
      if (containerStatuses.some((status) => status.state?.running || status.state?.waiting)) {
        return "Terminating";
      } else if (this.metadata.finalizers?.length) {
        return "Finalizing";
      }
    }

    return this.getContainersStatusReason() ?? (this.getStatusPhase() || "Waiting");
  }

  private getContainersStatusReason(): string | undefined {
    const { initContainerStatuses = [], containerStatuses = [] } = this.status ?? {};
    const initContainers = this.getInitContainers();

    for (const [index, { name, state }] of initContainerStatuses.entries()) {
      const isSidecar = initContainers.find((container) => container.name === name)?.restartPolicy === "Always";

      if (state?.terminated?.exitCode === 0 || (isSidecar && state?.running)) {
        continue;
      }

      if (state?.terminated) {
        return `Init:${terminatedReason(state.terminated)}`;
      }

      if (state?.waiting?.reason && state.waiting.reason !== "PodInitializing") {
        return `Init:${state.waiting.reason}`;
      }

      return `Init:${index}/${initContainers.length}`;
    }

    // The first container with a reason gives the pod's, as in kubectl's printPod.
    let reason: string | undefined;
    let errorReason: string | undefined;
    let hasRunning = false;

    for (const { state, ready } of containerStatuses) {
      if (state?.waiting?.reason) {
        reason ||= state.waiting.reason;
      } else if (state?.terminated) {
        const ownReason = terminatedReason(state.terminated);

        reason ||= ownReason;

        if (state.terminated.exitCode !== 0) {
          errorReason ??= ownReason;
        }
      } else if (ready && state?.running) {
        hasRunning = true;
      }
    }

    // A container that completed does not speak for the others.
    if (reason === "Completed") {
      const podIsReady = this.getConditions().some(({ type, status }) => type === "Ready" && status === "True");

      if (hasRunning && podIsReady) {
        return "Running";
      }

      if (errorReason) {
        return errorReason;
      }

      if (hasRunning) {
        return "NotReady";
      }
    }

    return reason;
  }

  getStatusPhase() {
    return this.status?.phase;
  }

  getConditions() {
    return this.status?.conditions ?? [];
  }

  /**
   * The `PodResizePending` and `PodResizeInProgress` conditions that are `True`: a resize of the
   * resources of the Pod or of its containers that the node has not applied yet, with the reason
   * (`Deferred`, `Infeasible` or, for one in progress, `Error`) and the message of the node.
   */
  getResizeConditions(): PodCondition[] {
    return this.getConditions().filter(
      ({ type, status }) => (type === "PodResizePending" || type === "PodResizeInProgress") && status === "True",
    );
  }

  getVolumes() {
    return this.spec?.volumes ?? [];
  }

  getSecrets(): string[] {
    return this.getVolumes()
      .map((vol) => vol.secret?.secretName)
      .filter(isDefined);
  }

  getNodeSelectors(): string[] {
    return Object.entries(this.spec?.nodeSelector ?? {}).map((values) => values.join(": "));
  }

  getTolerations() {
    return this.spec?.tolerations ?? [];
  }

  getAffinity(): Affinity {
    return this.spec?.affinity ?? {};
  }

  getTopologySpreadConstraints(): TopologySpreadConstraint[] {
    return this.spec?.topologySpreadConstraints ?? [];
  }

  getSchedulingGates(): PodSchedulingGate[] {
    return this.spec?.schedulingGates ?? [];
  }

  hasIssues() {
    const phase = this.getStatusPhase();

    if (!phase) {
      return true;
    }

    if (phase === "Succeeded") {
      return false;
    }

    if (phase === "Failed" || phase === "Pending" || phase === "Unknown") {
      return true;
    }

    // "Running" pods can still have container or readiness-gate issues.
    if (this.hasCrashLoopingContainers()) {
      return true;
    }

    const podIsReady = this.getConditions().some(({ type, status }) => type === "Ready" && status === "True");

    if (!podIsReady) {
      if (this.hasUnreadyContainers()) {
        return true;
      }

      if (this.hasGateReadinessIssues()) {
        return true;
      }
    }

    return false;
  }

  private hasCrashLoopingContainers() {
    for (const { state } of this.getContainerStatuses()) {
      if (state?.waiting?.reason === "CrashLoopBackOff") {
        return true;
      }
    }
    return false;
  }

  private hasUnreadyContainers() {
    const { containerStatuses = [], initContainerStatuses = [] } = this.status ?? {};

    const statusesByName = new Map<string, PodContainerStatus>();

    for (const status of initContainerStatuses) {
      statusesByName.set(status.name, status);
    }

    for (const status of containerStatuses) {
      statusesByName.set(status.name, status);
    }

    for (const { name, restartPolicy } of this.getInitContainers()) {
      if (restartPolicy !== "Always") {
        continue;
      }

      if (this.isContainerStatusUnready(statusesByName.get(name))) {
        return true;
      }
    }

    for (const { name } of this.getContainers()) {
      if (this.isContainerStatusUnready(statusesByName.get(name))) {
        return true;
      }
    }

    return false;
  }

  private isContainerStatusUnready(status?: PodContainerStatus) {
    if (!status) {
      return true;
    }

    if (status.ready) {
      return false;
    }

    return status.state?.terminated?.exitCode !== 0;
  }

  private hasGateReadinessIssues() {
    // Kubelet's Ready condition fails when any configured readiness gate is missing or not True.
    const readinessGates = this.spec?.readinessGates;

    if (!readinessGates?.length) {
      return false;
    }

    const conditionStatuses = new Map(this.getConditions().map(({ type, status }) => [type, status]));

    for (const { conditionType } of readinessGates) {
      if (conditionStatuses.get(conditionType) !== "True") {
        return true;
      }
    }

    return false;
  }

  getLivenessProbe(container: Container) {
    return this.getProbe(container, container.livenessProbe);
  }

  getReadinessProbe(container: Container) {
    return this.getProbe(container, container.readinessProbe);
  }

  getStartupProbe(container: Container) {
    return this.getProbe(container, container.startupProbe);
  }

  /**
   * The action of the `postStart` hook of a container, formatted like a probe, or an empty list
   * when the container has none.
   */
  getPostStartHook(container: Container): string[] {
    return this.getHandlerItems(container, container.lifecycle?.postStart);
  }

  /**
   * The action of the `preStop` hook of a container, formatted like a probe, or an empty list
   * when the container has none.
   */
  getPreStopHook(container: Container): string[] {
    return this.getHandlerItems(container, container.lifecycle?.preStop);
  }

  private getProbe(container: Container, probe: Probe | undefined): string[] {
    if (!probe) {
      return [];
    }

    const {
      initialDelaySeconds = 0,
      timeoutSeconds = 0,
      periodSeconds = 0,
      successThreshold = 0,
      failureThreshold = 0,
    } = probe;

    return [
      ...this.getHandlerItems(container, probe),
      `delay=${initialDelaySeconds}s`,
      `timeout=${timeoutSeconds}s`,
      `period=${periodSeconds}s`,
      `#success=${successThreshold}`,
      `#failure=${failureThreshold}`,
    ];
  }

  private getHandlerItems(container: Container, handler: Probe | LifecycleHandler | undefined): string[] {
    const items: string[] = [];

    if (!handler) {
      return items;
    }

    const { httpGet, exec, tcpSocket } = handler;

    // HTTP Request
    if (httpGet) {
      const { path = "", port, host = "", scheme = "HTTP" } = httpGet;
      const resolvedPort =
        typeof port === "number"
          ? port
          : // Try and find the port number associated witht the name or fallback to the name itself
            container.ports?.find((containerPort) => containerPort.name === port)?.containerPort || port;

      items.push("http-get", `${scheme.toLowerCase()}://${host}:${resolvedPort}${path}`);
    }

    // Command
    if (exec?.command) {
      items.push(`exec [${exec.command.join(" ")}]`);
    }

    // TCP Probe
    if (tcpSocket?.port) {
      items.push(`tcp-socket :${tcpSocket.port}`);
    }

    // gRPC Probe
    if ("grpc" in handler && handler.grpc) {
      const { port, service, mode } = handler.grpc;

      items.push(`grpc :${port}`);

      if (service) {
        items.push(`service=${service}`);
      }

      if (mode) {
        items.push(`mode=${mode}`);
      }
    }

    // Sleep
    if ("sleep" in handler && handler.sleep) {
      items.push(`sleep ${handler.sleep.seconds}s`);
    }

    return items;
  }

  getNodeName(): string | undefined {
    return this.spec?.nodeName;
  }

  getSelectedNodeOs(): string | undefined {
    return this.spec?.nodeSelector?.["kubernetes.io/os"] || this.spec?.nodeSelector?.["beta.kubernetes.io/os"];
  }

  getIPs(): string[] {
    const podIPs = this.status?.podIPs ?? [];

    return podIPs.map((value) => value.ip);
  }

  getHostIPs(): string[] {
    const hostIPs = this.status?.hostIPs ?? [];

    return hostIPs.map((value) => value.ip);
  }
}
