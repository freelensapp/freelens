/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { parseKubeApi } from "@freelensapp/kube-api";

export type KubeResource =
  | "namespaces"
  | "nodes"
  | "events"
  | "resourcequotas"
  | "services"
  | "limitranges"
  | "leases"
  | "secrets"
  | "configmaps"
  | "ingresses"
  | "ingressclasses"
  | "networkpolicies"
  | "persistentvolumeclaims"
  | "persistentvolumes"
  | "storageclasses"
  | "volumeattachments"
  | "pods"
  | "daemonsets"
  | "deployments"
  | "statefulsets"
  | "replicasets"
  | "replicationcontrollers"
  | "jobs"
  | "cronjobs"
  | "endpoints"
  | "endpointslices"
  | "customresourcedefinitions"
  | "horizontalpodautoscalers"
  | "verticalpodautoscalers"
  | "podsecuritypolicies"
  | "poddisruptionbudgets"
  | "priorityclasses"
  | "runtimeclasses"
  | "roles"
  | "clusterroles"
  | "rolebindings"
  | "clusterrolebindings"
  | "serviceaccounts"
  | "certificatesigningrequests"
  | "mutatingadmissionpolicies"
  | "mutatingadmissionpolicybindings"
  | "mutatingwebhookconfigurations"
  | "validatingadmissionpolicies"
  | "validatingadmissionpolicybindings"
  | "validatingwebhookconfigurations";

export interface KubeApiResource {
  kind: string;
  group: string; // api-group, if empty then "core"
  version: string; // the version of the group that serves it
  apiName: string;
  namespaced: boolean;
  /** The short names that discovery reports for the resource, such as `deploy`; absent when it reports none. */
  shortNames?: string[];
}

export interface KubeApiResourceDescriptor {
  apiName: string;
  group: string; // api-group, if empty then "core"
}

export const formatKubeApiResource = (desc: KubeApiResourceDescriptor) =>
  desc.group ? `${desc.group}/${desc.apiName}` : desc.apiName;

/**
 * The resource that a class of kube objects is served as, read from its `apiBase`.
 */
export const getKubeApiResourceOf = ({ apiBase }: { readonly apiBase: string }): KubeApiResourceDescriptor => {
  const parsed = parseKubeApi(apiBase);

  if (!parsed) {
    throw new Error(`"${apiBase}" is not the API base of a resource`);
  }

  return { apiName: parsed.resource, group: parsed.apiGroup };
};

export interface KubeApiResourceData {
  kind: string; // resource type (e.g. "Namespace")
  group: string; // api-group, if empty then "core"
  namespaced: boolean;
}

export const apiResourceRecord: Record<KubeResource, KubeApiResourceData> = {
  certificatesigningrequests: {
    kind: "CertificateSigningRequest",
    group: "certificates.k8s.io",
    namespaced: false,
  },
  clusterroles: {
    kind: "ClusterRole",
    group: "rbac.authorization.k8s.io",
    namespaced: false,
  },
  clusterrolebindings: {
    kind: "ClusterRoleBinding",
    group: "rbac.authorization.k8s.io",
    namespaced: false,
  },
  configmaps: {
    kind: "ConfigMap",
    group: "",
    namespaced: true,
  },
  cronjobs: {
    kind: "CronJob",
    group: "batch",
    namespaced: true,
  },
  customresourcedefinitions: {
    kind: "CustomResourceDefinition",
    group: "apiextensions.k8s.io",
    namespaced: false,
  },
  daemonsets: {
    kind: "DaemonSet",
    group: "apps",
    namespaced: true,
  },
  deployments: {
    kind: "Deployment",
    group: "apps",
    namespaced: true,
  },
  endpoints: {
    kind: "Endpoint",
    group: "",
    namespaced: true,
  },
  endpointslices: {
    kind: "EndpointSlice",
    group: "discovery.k8s.io",
    namespaced: true,
  },
  events: {
    kind: "Event",
    group: "",
    namespaced: true,
  },
  horizontalpodautoscalers: {
    kind: "HorizontalPodAutoscaler",
    group: "autoscaling",
    namespaced: true,
  },
  ingresses: {
    kind: "Ingress",
    group: "networking.k8s.io",
    namespaced: true,
  },
  ingressclasses: {
    kind: "IngressClass",
    group: "networking.k8s.io",
    namespaced: false,
  },
  jobs: {
    kind: "Job",
    group: "batch",
    namespaced: true,
  },
  namespaces: {
    kind: "Namespace",
    group: "",
    namespaced: false,
  },
  limitranges: {
    kind: "LimitRange",
    group: "",
    namespaced: true,
  },
  leases: {
    kind: "Lease",
    group: "",
    namespaced: true,
  },
  mutatingadmissionpolicies: {
    kind: "MutatingAdmissionPolicy",
    group: "admissionregistration.k8s.io",
    namespaced: false,
  },
  mutatingadmissionpolicybindings: {
    kind: "MutatingAdmissionPolicyBinding",
    group: "admissionregistration.k8s.io",
    namespaced: false,
  },
  mutatingwebhookconfigurations: {
    kind: "MutatingWebhookConfiguration",
    group: "admissionregistration.k8s.io",
    namespaced: false,
  },
  validatingadmissionpolicies: {
    kind: "ValidatingAdmissionPolicy",
    group: "admissionregistration.k8s.io",
    namespaced: false,
  },
  validatingadmissionpolicybindings: {
    kind: "ValidatingAdmissionPolicyBinding",
    group: "admissionregistration.k8s.io",
    namespaced: false,
  },
  validatingwebhookconfigurations: {
    kind: "ValidatingWebhookConfiguration",
    group: "admissionregistration.k8s.io",
    namespaced: false,
  },
  networkpolicies: {
    kind: "NetworkPolicy",
    group: "networking.k8s.io",
    namespaced: true,
  },
  nodes: {
    kind: "Node",
    group: "",
    namespaced: false,
  },
  persistentvolumes: {
    kind: "PersistentVolume",
    group: "",
    namespaced: false,
  },
  persistentvolumeclaims: {
    kind: "PersistentVolumeClaim",
    group: "",
    namespaced: true,
  },
  pods: {
    kind: "Pod",
    group: "",
    namespaced: true,
  },
  poddisruptionbudgets: {
    kind: "PodDisruptionBudget",
    group: "policy",
    namespaced: true,
  },
  podsecuritypolicies: {
    kind: "PodSecurityPolicy",
    group: "policy",
    namespaced: false,
  },
  priorityclasses: {
    kind: "PriorityClass",
    group: "scheduling.k8s.io",
    namespaced: false,
  },
  runtimeclasses: {
    kind: "RuntimeClass",
    group: "node.k8s.io",
    namespaced: false,
  },
  resourcequotas: {
    kind: "ResourceQuota",
    group: "",
    namespaced: true,
  },
  replicasets: {
    kind: "ReplicaSet",
    group: "apps",
    namespaced: true,
  },
  replicationcontrollers: {
    kind: "ReplicationController",
    group: "", // core
    namespaced: true,
  },
  roles: {
    kind: "Role",
    group: "rbac.authorization.k8s.io",
    namespaced: true,
  },
  rolebindings: {
    kind: "RoleBinding",
    group: "rbac.authorization.k8s.io",
    namespaced: true,
  },
  secrets: {
    kind: "Secret",
    group: "",
    namespaced: true,
  },
  serviceaccounts: {
    kind: "ServiceAccount",
    group: "",
    namespaced: true,
  },
  services: {
    kind: "Service",
    group: "",
    namespaced: true,
  },
  statefulsets: {
    kind: "StatefulSet",
    group: "apps",
    namespaced: true,
  },
  storageclasses: {
    kind: "StorageClass",
    group: "storage.k8s.io",
    namespaced: false,
  },
  volumeattachments: {
    kind: "VolumeAttachment",
    group: "storage.k8s.io",
    namespaced: false,
  },
  verticalpodautoscalers: {
    kind: "VerticalPodAutoscaler",
    group: "autoscaling.k8s.io",
    namespaced: true,
  },
};
