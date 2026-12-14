/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import React from "react";

/**
 * True for the cells rendered inside a `<TableHead>`, so that a `<TableCell>`
 * knows it holds the title of a column rather than a value.
 */
export const TableHeadContext = React.createContext(false);
