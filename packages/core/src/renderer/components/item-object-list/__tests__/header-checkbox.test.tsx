/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Observer } from "mobx-react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { ItemStore } from "../../../../common/item.store";
import { NonInjectedItemListLayoutContent } from "../content";

import type { ItemObject, TableCellProps } from "@freelensapp/list-layout";

import type { ItemListLayoutContentProps } from "../content";

const makeItem = (id: string): ItemObject => ({
  getId: () => id,
  getName: () => `name-${id}`,
});

const items = [makeItem("uid-1"), makeItem("uid-2"), makeItem("disabled")];

class SelectableStore extends ItemStore<ItemObject> {}

// The checkbox that selects every item: the <Observer> at the start of the table head.
const renderCheckbox = () => {
  const store = new SelectableStore();
  const customizeTableRowProps = vi.fn((item: ItemObject) => ({ disabled: item.getId() === "disabled" }));
  const content = new NonInjectedItemListLayoutContent({
    getFilters: () => [],
    className: "",
    getItems: () => items,
    store,
    getIsReady: () => true,
    isSelectable: true,
    renderTableHeader: [{ title: "Name" }],
    customizeTableRowProps,
    renderTableContents: (item: ItemObject) => [item.getName()],
    activeTheme: { get: () => ({ type: "dark" }) },
  } as unknown as ConstructorParameters<typeof NonInjectedItemListLayoutContent>[0] &
    ItemListLayoutContentProps<ItemObject, boolean>);
  // Rendered again for each read, as the list's render does with the selection it picked.
  const checkbox = () => {
    const head = content.renderTableHeader(store.pickOnlySelected(items).length > 0) as React.ReactElement<{
      children: React.ReactNode;
    }>;
    const observer = React.Children.toArray(head.props.children).find(
      (child) => React.isValidElement(child) && child.type === Observer,
    ) as React.ReactElement<{ children: () => React.ReactElement<TableCellProps> }>;

    return observer.props.children().props;
  };

  return { store, customizeTableRowProps, checkbox };
};

describe("<ItemListLayoutContent> checkbox of the table head", () => {
  it("is not checked, without customizing a row, while nothing is selected", () => {
    const { checkbox, customizeTableRowProps } = renderCheckbox();

    expect(checkbox().isChecked).toBe(false);
    expect(customizeTableRowProps).not.toHaveBeenCalled();
  });

  it("selects every enabled item, and is checked once they are all selected", () => {
    const { checkbox, store } = renderCheckbox();
    const event = { preventDefault: () => {}, stopPropagation: () => {} } as React.MouseEvent<HTMLDivElement>;

    store.select(items[0]);
    expect(checkbox().isChecked).toBe(false);

    checkbox().onClick?.(event);

    expect([...store.selectedItemsIds]).toEqual(["uid-1", "uid-2"]);
    expect(checkbox().isChecked).toBe(true);
  });
});
