/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectFilter } from "../namespaces/namespace-select-filter";
import { ResourceMap } from "./resource-map";
import styles from "./resource-map-page.module.scss";

import type { ResourceMapKind } from "./source";

export interface ResourceMapPageProps {
  /** The section of the sidebar that the map is in, such as `workloads`. */
  section: string;
  kinds: readonly ResourceMapKind[];
}

/** The map of a section of the sidebar. */
export const ResourceMapPage = ({ section, kinds }: ResourceMapPageProps) => (
  <SiblingsInTabLayout>
    <div className={styles.page} data-testid={`page-for-${section}-map`}>
      <div className={styles.header}>
        <h5>Resource Map</h5>
        <NamespaceSelectFilter id={`${section}-map-namespace-select-filter-input`} />
      </div>
      <ResourceMap kinds={kinds} height="fill" data-testid={`${section}-map`} />
    </div>
  </SiblingsInTabLayout>
);
