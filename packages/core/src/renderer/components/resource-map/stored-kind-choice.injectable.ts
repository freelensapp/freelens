/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getOrInsertSet, toggle } from "@freelensapp/utilities";
import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { action, compareStructural, computed } from "mobx";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";

import type { IComputedValue } from "mobx";

import type { KindChoice } from "./kind-choice";
import type { ResourceMapSection } from "./registration";

export interface StoredKindChoice extends Omit<KindChoice, "hidden"> {
  readonly hidden: IComputedValue<ReadonlySet<string>>;
}

/**
 * The kinds that the user hides on the map of a section. They are a preference, as the hidden columns of the tables are,
 * so they hold for every cluster. A kind that is not on the map, such as one of a disabled extension, stays stored.
 */
const storedKindChoiceInjectable = getInjectable({
  id: "stored-resource-map-kind-choice",

  instantiate: (di, section: ResourceMapSection): StoredKindChoice => {
    const state = di.inject(userPreferencesStateInjectable);

    return {
      // The stored set changes in place, and is replaced by an equal one when another preference changes in another frame.
      hidden: computed(() => new Set(state.hiddenResourceMapKinds.get(section)), { equals: compareStructural }),
      toggle: action((key) => toggle(getOrInsertSet(state.hiddenResourceMapKinds, section), key)),
      showAll: action((keysOnMap) => {
        const stored = state.hiddenResourceMapKinds.get(section);

        for (const key of keysOnMap) stored?.delete(key);
      }),
    };
  },

  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, section: ResourceMapSection) => section,
  }),
});

export default storedKindChoiceInjectable;
