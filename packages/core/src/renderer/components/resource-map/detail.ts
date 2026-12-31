/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

interface Template {
  readonly spec?: { readonly containers?: readonly { readonly image?: string }[] };
}

/** The tag of an image, or the beginning of its digest. The colon of a port comes before a slash. */
const versionOf = (image: string | undefined) => {
  const [name, digest] = image?.split("@") ?? [];
  const tag = /:([^:/]+)$/.exec(name ?? "")?.[1];

  return tag ?? digest?.replace(/^\w+:/, "").slice(0, 7);
};

const portsOf = (ports: readonly { readonly port?: number }[] = []) => {
  const [first, ...others] = ports.map(({ port }) => port).filter((port) => port !== undefined);

  return first === undefined ? undefined : `:${first}${others.length > 0 ? ` +${others.length}` : ""}`;
};

/** What tells an object of a built-in kind from the others of it, besides its name. */
export const detailOf = (object: KubeObject): string | undefined => {
  switch (kindKeyOf(object)) {
    case "apps/Deployment":
    case "apps/StatefulSet":
    case "apps/DaemonSet":
      return versionOf((object.spec as { template?: Template })?.template?.spec?.containers?.[0]?.image);
    case "batch/CronJob":
      return (object.spec as { schedule?: string })?.schedule;
    case "networking.k8s.io/Ingress":
      return (object.spec as { rules?: readonly { host?: string }[] })?.rules?.find(({ host }) => host)?.host;
    case "/Service":
      return portsOf((object.spec as { ports?: readonly { port?: number }[] })?.ports);
    case "/PersistentVolumeClaim":
      return (
        (object.status as { capacity?: { storage?: string } })?.capacity?.storage ??
        (object.spec as { resources?: { requests?: { storage?: string } } })?.resources?.requests?.storage
      );
    case "/PersistentVolume":
      return (object.spec as { capacity?: { storage?: string } })?.capacity?.storage;
    default:
      return undefined;
  }
};
