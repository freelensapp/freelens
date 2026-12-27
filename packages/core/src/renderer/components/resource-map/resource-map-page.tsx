/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectFilter } from "../namespaces/namespace-select-filter";
import registeredResourceMapKindsInjectable from "./registered-kinds.injectable";
import { withRegisteredKinds } from "./registration";
import { ResourceMap } from "./resource-map";
import styles from "./resource-map-page.module.scss";

import type { IComputedValue } from "mobx";

import type { ResourceMapKind } from "./kinds";
import type { ResourceMapSection } from "./registration";

export interface ResourceMapPageProps {
  section: ResourceMapSection;
  kinds: readonly ResourceMapKind[];
}

interface Dependencies {
  registeredKinds: IComputedValue<ResourceMapKind[]>;
}

const NonInjectedResourceMapPage = observer(
  ({ section, kinds, registeredKinds }: ResourceMapPageProps & Dependencies) => {
    return (
      <SiblingsInTabLayout>
        <div className={styles.page} data-testid={`page-for-${section}-map`}>
          <div className={styles.header}>
            <h5>Resource Map</h5>
            <NamespaceSelectFilter id={`${section}-map-namespace-select-filter-input`} />
          </div>
          <ResourceMap
            kinds={withRegisteredKinds(kinds, registeredKinds.get())}
            height="fill"
            data-testid={`${section}-map`}
          />
        </div>
      </SiblingsInTabLayout>
    );
  },
);

/** The map of a section of the sidebar, with the kinds that the extensions add to it. */
export const ResourceMapPage = withInjectables<Dependencies, ResourceMapPageProps>(NonInjectedResourceMapPage, {
  getProps: (di, props) => ({
    ...props,
    registeredKinds: di.inject(registeredResourceMapKindsInjectable, props.section),
  }),
});
