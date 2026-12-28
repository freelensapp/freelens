/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { compareShallow } from "mobx";
import { useRef } from "react";
import { kindKeyOf } from "./kind-key";
import { type KindReaders, type ReaderFailure, readerNames, readersOf } from "./kind-readers";
import { refOf } from "./object-ref";

import type { Logger } from "@freelensapp/logger";

import type { ResourceMapKind } from "./source";

/** All that the readers depend on, in one list. */
const partsOf = (kinds: readonly ResourceMapKind[]) =>
  kinds.flatMap((entry) => [kindKeyOf(entry), ...readerNames.map((name) => entry[name])]);

/**
 * The readers of the kinds, which stay the same ones as long as the functions do. They are called for every object with
 * every update of the map, so a function that fails is logged only the first time.
 */
export const useKindReaders = (kinds: readonly ResourceMapKind[], logger: Logger): KindReaders => {
  const failed = useRef(new Set<string>());
  const last = useRef<{ parts: readonly unknown[]; readers: KindReaders }>(undefined);
  const parts = partsOf(kinds);

  if (last.current && compareShallow(last.current.parts, parts)) return last.current.readers;

  const onFailure = ({ reader, object, index, error }: ReaderFailure) => {
    const { kind, namespace, name } = refOf(object);
    const key = `${reader} ${kindKeyOf(object)} ${index}`;

    if (failed.current.has(key)) return;

    failed.current.add(key);
    logger.error(
      `[RESOURCE-MAP]: "${reader}" of ${kind} failed for ${[namespace, name].filter(Boolean).join("/")}: ${error}`,
      error,
    );
  };

  last.current = { parts, readers: readersOf(kinds, onFailure) };

  return last.current.readers;
};
