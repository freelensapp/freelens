/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ItemStore } from "../item.store";

import type { ItemSorting } from "../item.store";

class Item {
  constructor(
    readonly id: string,
    readonly rank: number,
    readonly status = "",
  ) {}

  getId() {
    return this.id;
  }

  getName() {
    return this.id;
  }
}

class RankedStore extends ItemStore<Item> {
  protected readonly sorting: ItemSorting<Item> = { by: [(item) => item.rank], order: "desc" };

  update(item: Item) {
    return this.updateItem(item, async () => item);
  }

  load(item: Item, sortItems?: boolean) {
    return this.loadItem(async () => item, sortItems);
  }
}

describe("ItemStore", () => {
  let store: RankedStore;
  const ids = () => store.items.map((item) => item.getId());

  beforeEach(() => {
    store = new RankedStore();
    store.items.replace([new Item("a", 4), new Item("b", 3), new Item("c", 2), new Item("d", 1)]);
  });

  it("picks the selected items in their order", () => {
    store.select(store.items[2]);
    store.select(store.items[0]);

    expect(store.pickOnlySelected(store.items).map((item) => item.getId())).toEqual(["a", "c"]);
  });

  it("picks no items without reading their ids while nothing is selected", () => {
    const getId = vi.spyOn(store.items[0], "getId");

    expect(store.pickOnlySelected(store.items)).toEqual([]);
    expect(getId).not.toHaveBeenCalled();
  });

  it("sorts by the declared sorting", () => {
    store.items.replace(store["sortItems"]([new Item("a", 1), new Item("b", 2)]));

    expect(ids()).toEqual(["b", "a"]);
  });

  it("sorts names with numbers in natural order by default", () => {
    class NamedStore extends ItemStore<Item> {}

    const names = ["manual10", "manual5", "manual12", "manual1"];
    const sorted = new NamedStore()["sortItems"](names.map((name) => new Item(name, 0)));

    expect(sorted.map((item) => item.getId())).toEqual(["manual1", "manual5", "manual10", "manual12"]);
  });

  it.each([
    { order: "asc", expected: ["b", "c", "null", "undefined", "NaN"] },
    { order: "desc", expected: ["NaN", "undefined", "null", "c", "b"] },
  ] as const)("puts null, undefined and NaN last ascending and first descending ($order)", ({ order, expected }) => {
    const items = [
      new Item("c", 2),
      new Item("NaN", Number.NaN),
      new Item("undefined", undefined as never),
      new Item("b", 1),
      new Item("null", null as never),
    ];

    expect(store["sortItems"](items, [(item) => item.rank], order).map((item) => item.getId())).toEqual(expected);
  });

  describe.each(["update", "load"] as const)("%s", (method) => {
    it("sorts when the sort key changes", async () => {
      await store[method](new Item("b", 0));

      expect(ids()).toEqual(["a", "c", "d", "b"]);
    });

    it("replaces the item in place without sorting when the sort key does not change", async () => {
      const sort = vi.spyOn(store, "sortItems" as never);

      await store[method](new Item("b", 3, "ready"));

      expect(ids()).toEqual(["a", "b", "c", "d"]);
      expect(store.items[1].status).toBe("ready");
      expect(sort).not.toHaveBeenCalled();
    });

    it("sorts an item that was not in the store into place", async () => {
      await store[method](new Item("bb", 2.5));

      expect(ids()).toEqual(["a", "b", "bb", "c", "d"]);
    });
  });

  it("does not sort a loaded item when told not to", async () => {
    await store.load(new Item("b", 0), false);

    expect(ids()).toEqual(["a", "b", "c", "d"]);
  });

  it("sorts on every replacement when a subclass overrides sortItems", async () => {
    class CustomSortStore extends RankedStore {
      protected sortItems(items: Item[]) {
        return super.sortItems(items, [(item) => item.status]);
      }
    }

    store = new CustomSortStore();
    store.items.replace([new Item("a", 1, "a"), new Item("b", 1, "b")]);

    await store.update(new Item("a", 1, "z"));

    expect(ids()).toEqual(["b", "a"]);
  });
});
