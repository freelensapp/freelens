/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observable } from "mobx";

const installingKeys = observable.set<string>();
// The value says whether the update installs the same version again.
const updatingKeys = observable.map<string, boolean>();

export const markMarketplaceInstalling = (key: string): void => {
  installingKeys.add(key);
};

export const clearMarketplaceInstalling = (key: string): void => {
  installingKeys.delete(key);
};

export const isMarketplaceInstalling = (key: string): boolean => installingKeys.has(key);

export const markMarketplaceUpdating = (key: string, isReinstall = false): void => {
  updatingKeys.set(key, isReinstall);
};

export const clearMarketplaceUpdating = (key: string): void => {
  updatingKeys.delete(key);
};

export const isMarketplaceUpdating = (key: string): boolean => updatingKeys.has(key);

export const isMarketplaceReinstalling = (key: string): boolean => updatingKeys.get(key) === true;
