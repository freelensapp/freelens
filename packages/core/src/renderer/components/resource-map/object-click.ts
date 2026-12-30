/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * What a click on an object of the map does:
 *
 * - `narrow-then-details`: the first click narrows the map down to the object and to what leads to or from it, and the
 *   next one on the same object opens its details,
 * - `narrow`: only narrows the map down,
 * - `details`: opens the details at once,
 * - `none`: nothing.
 *
 * What is collapsed, such as the pods of a workload, opens on a click in any case.
 */
export type ResourceMapObjectClick = "narrow-then-details" | "narrow" | "details" | "none";

export const narrowsMap = (click: ResourceMapObjectClick) => click === "narrow-then-details" || click === "narrow";

export const opensDetails = (click: ResourceMapObjectClick) => click === "narrow-then-details" || click === "details";
