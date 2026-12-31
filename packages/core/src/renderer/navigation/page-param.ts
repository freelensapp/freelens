/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Manage observable param from document's location.search
import { action } from "mobx";

import type { ObservableHistory } from "@freelensapp/routing";

export interface PageParamInit<Value = any> {
  name: string;
  defaultValue?: Value; // multi-values param must be defined with array-value, e.g. []
  parse?(value: string | string[]): Value; // from URL
  stringify?(value: Value): string | string[]; // to URL
}

export interface PageParamDependencies {
  readonly history: ObservableHistory<unknown>;
}

// `toString` writes the parameter after all the others, so an address that holds the same values in another order
// must still compare equal. The sort is stable: the values of a multi-value parameter keep their order.
const sortParams = (search: string): string => {
  const params = new URLSearchParams(search);

  params.sort();

  return params.toString();
};

// TODO: write tests
export class PageParam<Value = any> {
  readonly name: string;
  readonly isMulti: boolean;

  constructor(
    protected readonly dependencies: PageParamDependencies,
    private init: PageParamInit<Value>,
  ) {
    const { name, defaultValue } = init;

    this.name = name;
    this.isMulti = Array.isArray(defaultValue); // multi-values param
  }

  // should be a getter since `init.defaultValue` could be a getter too
  get defaultValue(): Value | undefined {
    return this.init.defaultValue;
  }

  parse(values: string | string[]): Value {
    const { parse } = this.init;

    if (parse) {
      return parse(values);
    }

    // return as-is ("string"-value based params)
    return values as unknown as Value;
  }

  stringify(value: Value = this.get()): string[] {
    const { stringify } = this.init;

    if (stringify) {
      return [stringify(value)].flat();
    }

    return [value].flat().map(String);
  }

  get(): Value {
    // TODO: cleanup
    return this.parse(this.getRaw()) ?? this.defaultValue!;
  }

  @action
  set(value: Value, { mergeGlobals = true, replaceHistory = false } = {}): void {
    const { history } = this.dependencies;
    // The history takes an empty parameter out of the address with an entry of its own, so it is left out here.
    const search = history.searchParams.normalize(this.toString({ mergeGlobals, value }));

    // A value that the address already holds would add an entry that Back goes through with nothing changing. The
    // address is read where `get()` reads it, so that a value read a step before a change is not written back.
    if (sortParams(search) === sortParams(history.searchParams.toString())) {
      return;
    }

    history.merge({ search }, replaceHistory);
  }

  /**
   * Set stringified raw value(s) and update `document.location.search`
   * @param {string | string[]} value
   */
  @action
  setRaw(value: string | string[]): void {
    const values: string[] = [value].flat();

    if (this.isMulti) {
      this.clear();
      values.forEach((value) => {
        this.dependencies.history.searchParams.append(this.name, value);
      });
    } else {
      this.dependencies.history.searchParams.set(this.name, values[0]);
    }
  }

  /**
   * Get stringified raw value(s) from `document.location.search`
   */
  getRaw(): string | string[] {
    const values: string[] = this.dependencies.history.searchParams.getAll(this.name);

    return this.isMulti ? values : values[0];
  }

  @action
  clear() {
    this.dependencies.history.searchParams.delete(this.name);
  }

  toString({ mergeGlobals = true, value = this.get() } = {}): string {
    let searchParams = new URLSearchParams();

    if (mergeGlobals) {
      searchParams = new URLSearchParams(this.dependencies.history.searchParams);
      searchParams.delete(this.name);
    }

    this.stringify(value).forEach((value) => {
      searchParams.append(this.name, value);
    });

    return searchParams.toString();
  }
}
