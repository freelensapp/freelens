/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kubeObjectListLayoutColumnInjectionToken } from "@freelensapp/list-layout";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getRandomIdInjectionToken } from "@freelensapp/random";
import { getInjectable } from "@ogre-tools/injectable";
import React from "react";
import { extensionRegistratorInjectionToken } from "../../../extensions/extension-loader/extension-registrator-injection-token";
import { KubeObjectListColumnOfExtension } from "./kube-object-list-column-of-extension";

import type { KubeObject } from "@freelensapp/kube-object";
import type { GeneralKubeObjectListLayoutColumn } from "@freelensapp/list-layout";

import type { LensRendererExtension } from "../../../extensions/lens-renderer-extension";
import type { KubeObjectListColumnsRegistration } from "../../../extensions/renderer-api/kube-object-registrations";

const isRegistration = (value: unknown): value is KubeObjectListColumnsRegistration =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as KubeObjectListColumnsRegistration).kind === "string" &&
  Array.isArray((value as KubeObjectListColumnsRegistration).apiVersions) &&
  Array.isArray((value as KubeObjectListColumnsRegistration).columns);

const extensionKubeObjectListColumnsRegistratorInjectable = getInjectable({
  id: "extension-kube-object-list-columns-registrator",

  instantiate: (di) => {
    const logger = di.inject(loggerInjectionToken);
    const getRandomId = di.inject(getRandomIdInjectionToken);

    return (ext) => {
      const extension = ext as LensRendererExtension;
      const registrations: unknown = extension.kubeObjectListColumns;

      if (!Array.isArray(registrations)) {
        logger.error(
          `[EXTENSIONS]: ${extension.name}: kubeObjectListColumns is rejected: it is not an array`,
        );

        return [];
      }

      const columns: GeneralKubeObjectListLayoutColumn[] = [];

      registrations.forEach((registration: unknown, index) => {
        if (!isRegistration(registration) || registration.columns.length === 0) {
          logger.error(
            `[EXTENSIONS]: ${extension.name}: kubeObjectListColumns[${index}] is rejected: it is not a registration`,
          );

          return;
        }

        for (const column of registration.columns) {
          if (!column?.id || !column.title || typeof column.Render !== "function") {
            logger.error(
              `[EXTENSIONS]: ${extension.name}: kubeObjectListColumns[${index}] has a column without id, title, or Render`,
            );
            continue;
          }

          const Render = column.Render;

          columns.push({
            id: `${extension.sanitizedExtensionId}-${column.id}`,
            kind: registration.kind,
            apiVersion: [...registration.apiVersions],
            priority: 50,
            header: { title: column.title, id: column.id, sortBy: column.sortBy ? column.id : undefined },
            ...(column.sortBy ? { sortingCallBack: column.sortBy } : {}),
            ...(column.search ? { searchFilter: column.search } : {}),
            content: (object: KubeObject) => (
              <KubeObjectListColumnOfExtension
                object={object}
                extensionName={extension.name}
                columnId={column.id}
                Render={Render}
              />
            ),
          });
        }
      });

      return columns.map((column) =>
        getInjectable({
          id: `extension-kube-object-list-column-${column.id}-${getRandomId()}`,
          instantiate: () => column,
          injectionToken: kubeObjectListLayoutColumnInjectionToken,
        }),
      );
    };
  },

  injectionToken: extensionRegistratorInjectionToken,
});

export default extensionKubeObjectListColumnsRegistratorInjectable;
