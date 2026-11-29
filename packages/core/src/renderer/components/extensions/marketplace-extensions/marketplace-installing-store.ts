/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observable } from "mobx";

interface Update {
  /** The update installs the same version again. */
  isReinstall: boolean;
  /** The user confirmed it in the installer, which asks only after the download. */
  isConfirmed: boolean;
}

const installingKeys = observable.set<string>();
const updates = observable.map<string, Update>();

export const markMarketplaceInstalling = (key: string): void => {
  installingKeys.add(key);
};

export const clearMarketplaceInstalling = (key: string): void => {
  installingKeys.delete(key);
};

export const isMarketplaceInstalling = (key: string): boolean => installingKeys.has(key);

export const markMarketplaceUpdating = (key: string, isReinstall = false): void => {
  updates.set(key, { isReinstall, isConfirmed: false });
};

export const confirmMarketplaceUpdating = (key: string): void => {
  const update = updates.get(key);

  if (update) updates.set(key, { ...update, isConfirmed: true });
};

export const clearMarketplaceUpdating = (key: string): void => {
  updates.delete(key);
};

export const isMarketplaceUpdating = (key: string): boolean => updates.has(key);

export const isMarketplaceReinstalling = (key: string): boolean => updates.get(key)?.isReinstall === true;

export const isMarketplaceUpdateConfirmed = (key: string): boolean => updates.get(key)?.isConfirmed === true;
