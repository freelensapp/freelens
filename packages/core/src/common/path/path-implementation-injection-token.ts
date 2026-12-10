/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { NodePathCopy } from "./node-path-copy";

/**
 * The path functions of the platform that both processes use: `sep`, `join`,
 * `basename` and `parse`. `joinPathsInjectable`, `getBasenameOfPathInjectable`,
 * `parsePathInjectable` and `fileSystemSeparatorInjectable` take theirs from
 * here.
 *
 * Each process registers exactly one implementation. Main registers
 * `node:path` itself; the renderer, which gets no Node, registers the copy of
 * `node-path-copy.ts`, in the variant of its platform. Both give the same
 * strings on the same platform.
 */
export type PathImplementation = Pick<NodePathCopy, "sep" | "join" | "basename" | "parse">;

export const pathImplementationInjectionToken = getInjectionToken<PathImplementation>({
  id: "path-implementation",
});
