/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectFilter } from "../namespaces/namespace-select-filter";
import { ResourceMap } from "./resource-map";
import styles from "./resource-map-page.module.scss";

import type { ResourceMapProps } from "./resource-map";

export interface ResourceMapPageProps extends Pick<ResourceMapProps, "kinds" | "connectedKinds"> {
  id: string;
}

/** The map of a section of the sidebar. */
export const ResourceMapPage = ({ id, ...props }: ResourceMapPageProps) => (
  <SiblingsInTabLayout>
    <div className={styles.page} data-testid={`page-for-${id}`}>
      <div className={styles.header}>
        <h5>Resource Map</h5>
        <NamespaceSelectFilter id={`${id}-namespace-select-filter-input`} />
      </div>
      <ResourceMap {...props} height="fill" data-testid={id} />
    </div>
  </SiblingsInTabLayout>
);
