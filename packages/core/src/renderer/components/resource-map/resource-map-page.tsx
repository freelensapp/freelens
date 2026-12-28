/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectFilter } from "../namespaces/namespace-select-filter";
import registeredResourceMapKindsInjectable from "./registered-kinds.injectable";
import { type ResourceMapSection, withRegisteredKinds } from "./registration";
import { ResourceMapWithChoice } from "./resource-map";
import styles from "./resource-map-page.module.scss";
import storedKindChoiceInjectable, { type StoredKindChoice } from "./stored-kind-choice.injectable";

import type { IComputedValue } from "mobx";

import type { ResourceMapKind } from "./source";

export interface ResourceMapPageProps {
  section: ResourceMapSection;
  kinds: readonly ResourceMapKind[];
}

interface Dependencies {
  registeredKinds: IComputedValue<ResourceMapKind[]>;
  storedKindChoice: StoredKindChoice;
}

const NonInjectedResourceMapPage = observer(
  ({ section, kinds, registeredKinds, storedKindChoice }: Dependencies & ResourceMapPageProps) => (
    <SiblingsInTabLayout>
      <div className={styles.page} data-testid={`page-for-${section}-map`}>
        <div className={styles.header}>
          <h5>Resource Map</h5>
          <NamespaceSelectFilter id={`${section}-map-namespace-select-filter-input`} />
        </div>
        <ResourceMapWithChoice
          kinds={withRegisteredKinds(kinds, registeredKinds.get())}
          kindChoice={{ ...storedKindChoice, hidden: storedKindChoice.hidden.get() }}
          height="fill"
          data-testid={`${section}-map`}
        />
      </div>
    </SiblingsInTabLayout>
  ),
);

/** The map of a section of the sidebar, with the kinds that the extensions add to it. */
export const ResourceMapPage = withInjectables<Dependencies, ResourceMapPageProps>(NonInjectedResourceMapPage, {
  getProps: (di, props) => ({
    ...props,
    registeredKinds: di.inject(registeredResourceMapKindsInjectable, props.section),
    storedKindChoice: di.inject(storedKindChoiceInjectable, props.section),
  }),
});
