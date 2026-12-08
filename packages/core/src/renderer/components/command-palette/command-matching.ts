/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createFilter } from "react-select";
import { formatKubeApiResource } from "../../../common/rbac";

import type { SidebarItemResource } from "@freelensapp/cluster-sidebar";

import type { FilterOptionOption } from "react-select";

import type { KubeApiResource } from "../../../common/rbac";
import type { RegisteredCommand } from "./registered-commands/commands";

export interface CommandOption {
  value: Pick<RegisteredCommand, "aliases">;
  label: string;
}

export type GetShortNames = (resource: SidebarItemResource) => string[];

/**
 * Looks up the short names that discovery reports for a resource, across all
 * the versions of its group that the cluster serves.
 */
export const getShortNamesFrom = (knownResources: readonly KubeApiResource[]): GetShortNames => {
  const shortNamesByResource = new Map<string, string[]>();

  for (const { apiName, group, shortNames = [] } of knownResources) {
    const key = formatKubeApiResource({ apiName, group });

    shortNamesByResource.set(key, [...(shortNamesByResource.get(key) ?? []), ...shortNames]);
  }

  return (resource) => shortNamesByResource.get(formatKubeApiResource(resource)) ?? [];
};

/**
 * The names that find the page of a resource in the command palette: the
 * plural, the plural with its group unless the group is the core one, and the
 * short names of the resource, lowercased and without duplicates.
 */
export const getResourceAliases = (resource: SidebarItemResource, getShortNames: GetShortNames): string[] => {
  const { apiName, group } = resource;
  const aliases = [apiName, ...(group ? [`${apiName}.${group}`] : []), ...getShortNames(resource)];

  return [...new Set(aliases.map((alias) => alias.toLowerCase()))];
};

const toSearchText = (input: string) => input.trim().toLowerCase();

const matchesTitle = createFilter<CommandOption>({
  stringify: (option) => option.label,
});

/**
 * Whether a command option matches the typed text: its title contains it, or
 * one of its aliases starts with it.
 */
export const matchesCommandOption = <Option extends CommandOption>(
  option: FilterOptionOption<Option>,
  input: string,
): boolean => {
  const searchText = toSearchText(input);

  return matchesTitle(option, input) || option.data.value.aliases.some((alias) => alias.startsWith(searchText));
};

/**
 * Puts the options with an alias equal to the typed text first, keeping the
 * order of the options otherwise.
 */
export const withExactAliasMatchesFirst = <Option extends CommandOption>(
  options: readonly Option[],
  input: string,
): Option[] => {
  const searchText = toSearchText(input);

  if (!searchText) {
    return [...options];
  }

  const isExactMatch = (option: Option) => option.value.aliases.includes(searchText);

  return [...options.filter(isExactMatch), ...options.filter((option) => !isExactMatch(option))];
};
