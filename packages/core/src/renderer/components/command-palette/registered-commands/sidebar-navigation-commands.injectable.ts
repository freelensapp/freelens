/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemsInjectable } from "@freelensapp/cluster-sidebar";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import hostedClusterInjectable from "../../../cluster-frame-context/hosted-cluster.injectable";
import { getResourceAliases, getShortNamesFrom } from "../command-matching";
import { isKubernetesClusterActive } from "./internal-commands.injectable";

import type { SidebarItemDeclaration } from "@freelensapp/cluster-sidebar";

import type { IComputedValue } from "mobx";

import type { GetShortNames } from "../command-matching";
import type { InternalCommandRegistration } from "./commands";

// CRD group titles embed zero-width spaces to allow line breaks in the sidebar.
const stripZeroWidthSpaces = (value: string): string => value.replaceAll("\u200b", "");

/**
 * Derives one command-palette entry per navigable sidebar leaf item.
 *
 * Grouping nodes (items with children, such as "Workloads" or CRD group
 * headers) are not emitted themselves; their titles form the breadcrumb prefix
 * for the leaves below them. Items whose title is not a plain string (possible
 * for extension-provided items) are skipped - those extensions can keep
 * registering explicit commands instead. A leaf that names the resource its
 * page lists is also found by the names of that resource.
 */
const deriveNavigationCommands = (
  items: SidebarItemDeclaration[],
  ancestorTitles: string[],
  getShortNames: GetShortNames,
): InternalCommandRegistration[] =>
  items.flatMap((item) => {
    if (typeof item.title !== "string") {
      return [];
    }

    const titles = [...ancestorTitles, stripZeroWidthSpaces(item.title)];

    if (item.children.length > 0) {
      return deriveNavigationCommands(item.children, titles, getShortNames);
    }

    return [
      {
        id: `navigation.${item.id}`,
        title: titles.join(": "),
        isActive: (context) => isKubernetesClusterActive(context) && item.isVisible.get(),
        action: () => item.onClick(),
        aliases: item.resource ? getResourceAliases(item.resource, getShortNames) : [],
      } satisfies InternalCommandRegistration,
    ];
  });

const sidebarNavigationCommandsInjectable = getInjectable({
  id: "sidebar-navigation-commands",

  instantiate: (di): IComputedValue<InternalCommandRegistration[]> => {
    const sidebarItems = di.inject(sidebarItemsInjectable);
    const hostedCluster = di.inject(hostedClusterInjectable);

    return computed(() =>
      deriveNavigationCommands(sidebarItems.get(), [], getShortNamesFrom(hostedCluster?.knownResources ?? [])),
    );
  },
});

export default sidebarNavigationCommandsInjectable;
