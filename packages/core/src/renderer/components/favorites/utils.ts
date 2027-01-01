/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { SidebarItemDeclaration } from "@freelensapp/cluster-sidebar";

export const flattenSidebarItems = (items: SidebarItemDeclaration[]): SidebarItemDeclaration[] => {
  return items.reduce((acc, item) => {
    acc.push(item);
    if (item.children?.length > 0) {
      acc.push(...flattenSidebarItems(item.children));
    }
    return acc;
  }, [] as SidebarItemDeclaration[]);
};
