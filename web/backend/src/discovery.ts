/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { request as httpRequest } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";

import type { KubeClients } from "./kube.ts";

/** One resource type the apiserver serves, as the renderer's cluster state carries it. */
export interface KubeApiResource {
  kind: string;
  /** Api group, empty for the core group. */
  group: string;
  version: string;
  apiName: string;
  namespaced: boolean;
}

interface DiscoveryResource {
  name?: string;
  kind?: string;
  namespaced?: boolean;
  verbs?: string[];
}

interface ResourceList {
  resources?: DiscoveryResource[];
}

interface GroupList {
  groups?: { name: string; preferredVersion?: { groupVersion?: string } }[];
}

/**
 * GET a path on the current cluster's apiserver with the kubeconfig's TLS and
 * credentials, parsed as JSON. This is the server-side counterpart of the
 * /api-kube proxy: discovery runs here rather than in the page.
 */
export async function apiserverGetJson<T>(kube: KubeClients, path: string): Promise<T> {
  const cluster = kube.currentCluster();

  if (!cluster?.server) {
    throw new Error("No current cluster in kubeconfig");
  }

  const target = new URL(cluster.server);
  const secure = target.protocol !== "http:";
  const opts: RequestOptions = {
    host: target.hostname,
    port: target.port || (secure ? 443 : 80),
    method: "GET",
    path,
    headers: { accept: "application/json" },
  };

  if (secure) {
    await kube.rawConfig().applyToHTTPSOptions(opts);
  }

  return new Promise<T>((resolve, reject) => {
    const req = (secure ? httpsRequest : httpRequest)(opts, (res) => {
      const chunks: Buffer[] = [];

      res.on("data", (chunk) => chunks.push(chunk as Buffer));
      res.on("error", reject);
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        const status = res.statusCode ?? 500;

        if (status >= 400) {
          reject(new Error(`GET ${path} returned ${status}: ${body.slice(0, 200)}`));
          return;
        }

        try {
          resolve(JSON.parse(body) as T);
        } catch {
          reject(new Error(`GET ${path} did not return JSON`));
        }
      });
    });

    req.on("error", reject);
    req.end();
  });
}

function collect(groupVersion: string, group: string, list: ResourceList, into: KubeApiResource[]): void {
  const version = groupVersion.includes("/") ? (groupVersion.split("/")[1] ?? "") : groupVersion;

  for (const resource of list.resources ?? []) {
    // Subresources ("pods/status") have no page of their own, and a type that
    // cannot be listed has nothing for a resource page to show.
    if (!resource.name || resource.name.includes("/") || !resource.verbs?.includes("list")) {
      continue;
    }

    into.push({
      kind: resource.kind ?? "",
      group,
      version,
      apiName: resource.name,
      namespaced: resource.namespaced ?? false,
    });
  }
}

/**
 * The resource types the current cluster actually serves, read from the
 * apiserver's own discovery documents: the core group at /api/v1, then every
 * group's preferred version. The Electron main does this on cluster activation
 * and the result drives `shouldShowResource`, so the sidebar and the routes
 * light up for exactly these types.
 *
 * A group that fails to answer (an aggregated apiserver that is down, say) is
 * skipped rather than failing the whole activation.
 */
export async function discoverKnownResources(kube: KubeClients): Promise<KubeApiResource[]> {
  const resources: KubeApiResource[] = [];

  const core = await apiserverGetJson<ResourceList>(kube, "/api/v1");

  collect("v1", "", core, resources);

  const { groups = [] } = await apiserverGetJson<GroupList>(kube, "/apis");

  await Promise.all(
    groups.map(async (group) => {
      const groupVersion = group.preferredVersion?.groupVersion;

      if (!groupVersion) return;

      try {
        const list = await apiserverGetJson<ResourceList>(kube, `/apis/${groupVersion}`);

        collect(groupVersion, group.name, list, resources);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        console.warn(`[freelens-web] skipping api group ${groupVersion}: ${message}`);
      }
    }),
  );

  return resources;
}

/** The `resourcesToShow` keys of a known-resource list, as formatKubeApiResource writes them. */
export function formatKubeApiResources(resources: KubeApiResource[]): string[] {
  return resources.map((resource) => (resource.group ? `${resource.group}/${resource.apiName}` : resource.apiName));
}
