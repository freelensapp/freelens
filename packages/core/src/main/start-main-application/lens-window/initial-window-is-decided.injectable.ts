/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { observable } from "mobx";

/**
 * Turns true once the start-up has begun opening the first application window,
 * or has left that to others, as a hidden start does. A window opened by anyone
 * else before that is registered a second time by the start-up, which then fails.
 */
const initialWindowIsDecidedInjectable = getInjectable({
  id: "initial-window-is-decided",
  instantiate: () => observable.box(false),
});

export default initialWindowIsDecidedInjectable;
