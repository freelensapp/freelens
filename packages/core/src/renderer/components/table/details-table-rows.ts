/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * A table in the details of an object turns virtual above this many rows, and
 * its list then scrolls inside a window of as many rows. The box around the
 * table takes the height of that window, so nothing below it is drawn over.
 */
export const detailsTableRows = 20;

// The height of a row with the default line height and paddings of `Table`.
const defaultRowHeight = 17 + 2 * 8;

export const detailsTableVirtualHeight = detailsTableRows * defaultRowHeight;
