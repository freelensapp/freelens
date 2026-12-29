/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { rectifyOrdering, sortCompare } from "@freelensapp/utilities";
import autoBind from "auto-bind";
import { isEqual } from "es-toolkit";
import { action, computed, observable, when } from "mobx";

import type { ItemObject } from "@freelensapp/list-layout";

/**
 * How a store orders its items: by the values of `by` in turn, `order` being
 * `"asc"` (default) or `"desc"`.
 */
export interface ItemSorting<Item> {
  readonly by: ((item: Item) => any)[];
  readonly order?: "asc" | "desc";
}

/**
 * `null`, `undefined` and then `NaN` sort after every other value, as they did
 * with `orderBy` of es-toolkit: last ascending, first descending. `<` and `>`
 * are false for each of them, so `sortCompare` alone would hold them equal to
 * every value, and the order would depend on the input.
 */
const sortedLast: unknown[] = [null, undefined, Number.NaN];
const lastRank = (value: unknown) => sortedLast.findIndex((last) => Object.is(last, value)) + 1;

function compareSortValues(left: unknown, right: unknown) {
  const rank = lastRank(left) - lastRank(right);

  return rank ? Math.sign(rank) : sortCompare(left, right);
}

export abstract class ItemStore<Item extends ItemObject> {
  protected defaultSorting = (item: Item) => item.getName();

  /**
   * The order of `items`, declared once: `sortItems` sorts by it, and
   * `sortKeyChanged` compares the same values to decide whether a replaced
   * item can have moved. Not part of the extension API.
   */
  protected readonly sorting: ItemSorting<Item> = { by: [(item) => this.defaultSorting(item)] };

  @observable accessor failedLoading = false;
  @observable accessor isLoading = false;
  @observable accessor isLoaded = false;
  @observable accessor items = observable.array<Item>([], { deep: false });
  @observable accessor selectedItemsIds = observable.set<string>();

  constructor() {
    autoBind(this);
  }

  @computed get selectedItems(): Item[] {
    return this.pickOnlySelected(this.items);
  }

  public pickOnlySelected(items: Item[]): Item[] {
    if (this.selectedItemsIds.size === 0) return [];

    return items.filter((item) => this.selectedItemsIds.has(item.getId()));
  }

  public getItems(): Item[] {
    return Array.from(this.items);
  }

  public getTotalCount(): number {
    return this.items.length;
  }

  getByName(name: string): Item | undefined {
    return this.items.find((item) => item.getName() === name);
  }

  getIndexById(id: string): number {
    return this.items.findIndex((item) => item.getId() === id);
  }

  /**
   * Return `items` sorted by the given ordering functions. If two elements of
   * `items` are sorted to the same "index" then the next sorting function is used
   * to determine where to place them relative to each other. Once the `sorting`
   * functions have been all exhausted then the order is unchanged (ie a stable sort).
   * @param items the items to be sorted (default: the current items in this store)
   * @param sorting list of functions to determine sort order (default: `this.sorting`, with its order)
   * @param order whether to sort from least to greatest (`"asc"` (default)) or vice-versa (`"desc"`)
   */
  @action
  protected sortItems(items: Item[] = this.items, sorting?: ((item: Item) => any)[], order?: "asc" | "desc"): Item[] {
    const by = sorting ?? this.sorting.by;
    const direction = (sorting ? order : (order ?? this.sorting.order)) ?? "asc";

    return [...items].sort((left, right) => {
      for (const sort of by) {
        const ordering = rectifyOrdering(compareSortValues(sort(left), sort(right)), direction);

        if (ordering) return ordering;
      }

      return 0;
    });
  }

  /**
   * Whether replacing `previous` with `next` can move it in a sorted `items`.
   * A subclass that overrides `sortItems` sorts by a comparator this class
   * cannot see, so for it every replacement can.
   */
  protected sortKeyChanged(previous: Item, next: Item): boolean {
    if (Object.getPrototypeOf(this).sortItems !== ItemStore.prototype.sortItems) {
      return true;
    }

    return this.sorting.by.some((sort) => !isEqual(sort(previous), sort(next)));
  }

  /**
   * Puts `item` in place of the stored item with the same id, or appends it
   * when there is none, and sorts when it can have moved. `items` has to stay
   * sorted outside a full sort: the watch flush of `KubeObjectStore` sorts
   * only when its own events change a sort key.
   */
  @action
  protected putItem(item: Item, sort = true): void {
    const index = this.getIndexById(item.getId());

    if (sort && (index < 0 || this.sortKeyChanged(this.items[index], item))) {
      const items = this.getItems();

      items.splice(index < 0 ? items.length : index, 1, item);
      this.items.replace(this.sortItems(items));
    } else if (index < 0) {
      this.items.push(item);
    } else {
      this.items[index] = item;
    }
  }

  protected async createItem(...args: any[]): Promise<any>;
  @action
  protected async createItem(request: () => Promise<Item>) {
    const newItem = await request();
    const item = this.items.find((item) => item.getId() === newItem.getId());

    if (item) {
      return item;
    } else {
      const items = this.sortItems([...this.items, newItem]);

      this.items.replace(items);

      return newItem;
    }
  }

  protected async loadItems(...args: any[]): Promise<any>;
  /**
   * Load items to this.items
   * @param request Function to return the items to be loaded.
   * @param sortItems If true, items will be sorted.
   * @param concurrency If true, concurrent loadItems() calls will all be executed. If false, only the first.
   * @returns
   */
  @action
  protected async loadItems(request: () => Promise<Item[] | any>, sortItems = true, concurrency = false) {
    if (this.isLoading) {
      await when(() => !this.isLoading);

      // If concurrency for loading is disabled, return instead of loading
      if (!concurrency) {
        return;
      }
    }
    this.isLoading = true;

    try {
      let items = await request();

      if (sortItems) items = this.sortItems(items);
      this.items.replace(items);
      this.isLoaded = true;
    } finally {
      this.isLoading = false;
    }
  }

  @action
  protected async loadItem(request: () => Promise<Item>, sortItems = true) {
    const item = await Promise.resolve(request()).catch(() => null);

    if (item) {
      this.putItem(item, sortItems);
    }

    return item;
  }

  @action
  protected async updateItem(item: Item, request: () => Promise<Item>) {
    const updatedItem = await request();

    this.putItem(updatedItem);

    return updatedItem;
  }

  @action
  protected async removeItem(item: Item, request: () => Promise<any>) {
    await request();
    this.items.remove(item);
    this.selectedItemsIds.delete(item.getId());
  }

  isSelected(item: Item) {
    return this.selectedItemsIds.has(item.getId());
  }

  @action
  select(item: Item) {
    this.selectedItemsIds.add(item.getId());
  }

  @action
  unselect(item: Item) {
    this.selectedItemsIds.delete(item.getId());
  }

  @action
  toggleSelection(item: Item) {
    if (this.isSelected(item)) {
      this.unselect(item);
    } else {
      this.select(item);
    }
  }

  @action
  toggleSelectionAll(visibleItems: Item[] = this.items) {
    const allSelected = visibleItems.every(this.isSelected);

    if (allSelected) {
      visibleItems.forEach(this.unselect);
    } else {
      visibleItems.forEach(this.select);
    }
  }

  isSelectedAll(visibleItems: Item[] = this.items) {
    if (!visibleItems.length) return false;

    return visibleItems.every(this.isSelected);
  }

  @action
  resetSelection() {
    this.selectedItemsIds.clear();
  }

  @action
  reset() {
    this.resetSelection();
    this.items.clear();
    this.selectedItemsIds.clear();
    this.isLoaded = false;
    this.isLoading = false;
  }

  async removeSelectedItems?(): Promise<any>;

  async removeItems?(items: Item[]): Promise<void>;

  *[Symbol.iterator]() {
    yield* this.items;
  }
}
