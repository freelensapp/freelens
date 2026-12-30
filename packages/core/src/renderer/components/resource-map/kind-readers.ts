/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapKind } from "./source";
import type {
  ResourceMapExpectations,
  ResourceMapExpected,
  ResourceMapKindRef,
  ResourceMapRelated,
  ResourceMapScope,
  ResourceMapStatus,
} from "./types";

/**
 * What the kinds on a map say about their objects. A kind can have several entries, as extensions add theirs to those
 * of the application.
 */
export interface KindReaders {
  /** The kinds whose objects are all shown, because one of their entries asks for it. */
  readonly mainKinds: readonly ResourceMapKindRef[];
  /** Whether an object of one of the other kinds is shown without a connection too. */
  readonly isShownAlone: (object: KubeObject, scope: ResourceMapScope) => boolean;
  /** What all the entries say that an object is connected with. */
  readonly relationsOf: (object: KubeObject) => readonly ResourceMapRelated[];
  /** What the last entry says that says something. */
  readonly statusOf: (object: KubeObject) => ResourceMapStatus | undefined;
  readonly shortStatusOf: (object: KubeObject) => string | undefined;
  readonly detailOf: (object: KubeObject) => string | undefined;
  /** What the first entry says that expects something on a side of an object. */
  readonly expectsOf: (object: KubeObject) => ResourceMapExpectations;
}

/** The functions of a kind, which say something about each object of it. */
export const readerNames = ["onlyConnected", "relate", "statusOf", "shortStatusOf", "detailOf", "expects"] as const;

export type ReaderName = (typeof readerNames)[number];

export interface ReaderFailure {
  readonly reader: ReaderName;
  readonly object: KubeObject;
  /** The place of the entry among those of the kind. */
  readonly index: number;
  readonly error: unknown;
}

const healths: ReadonlySet<unknown> = new Set<ResourceMapStatus["health"]>(["ok", "warning", "error", "unknown"]);

const isName = (value: unknown) => typeof value === "string" && value !== "";
const isNamed = (ref: Partial<ResourceMapKindRef> | undefined) => isName(ref?.kind) && isName(ref?.apiVersion);

// An extension can be written without types, or read a field that an object turns out not to have. What a function
// returns is checked here, where only what it says about the object is lost.

const checkText = (value: unknown): string | undefined => {
  if (value && typeof value !== "string") throw new Error(`it returned a ${typeof value} in place of a text`);

  return (value as string) || undefined;
};

const checkRelated = ({ ref, label, direction, optional }: ResourceMapRelated): ResourceMapRelated => {
  if (!isNamed(ref) || !isName(ref.name)) throw new Error('a "ref" has no "kind", "apiVersion" or "name"');

  // An object in no namespace often comes with an empty one, such as from the inventory of a Kustomization.
  return {
    ref: { ...ref, namespace: checkText(ref.namespace) },
    label: checkText(label),
    direction,
    optional: Boolean(optional),
  };
};

const checkStatus = (value: ResourceMapStatus | undefined): ResourceMapStatus | undefined => {
  if (!value) return undefined;
  if (!healths.has(value.health)) throw new Error(`there is no health "${value.health}"`);

  return { health: value.health, status: checkText(value.status) };
};

const checkExpectations = ({ before, after }: ResourceMapExpectations): ResourceMapExpectations => {
  for (const expected of [before, after]) {
    if (expected && !(isName(expected.what) && expected.kinds.every(isNamed))) {
      throw new Error('it expects something without "what", or of a kind without "kind" or "apiVersion"');
    }
  }

  return { before, after };
};

/**
 * Reads the entries of the kinds. A function that throws, or that returns something else than it should, says nothing:
 * that costs what it says about the object, and not the map.
 */
export const readersOf = (
  kinds: readonly ResourceMapKind[],
  onFailure: (failure: ReaderFailure) => void,
): KindReaders => {
  const entries = Map.groupBy(kinds, kindKeyOf);

  const read = <Result>(
    reader: ReaderName,
    object: KubeObject,
    readWith: (entry: ResourceMapKind) => Result | undefined,
  ): Result[] =>
    (entries.get(kindKeyOf(object)) ?? []).flatMap((entry, index) => {
      if (!entry[reader]) return [];

      try {
        const result = readWith(entry);

        return result === undefined ? [] : [result];
      } catch (error) {
        onFailure({ reader, object, index, error });

        return [];
      }
    });

  return {
    mainKinds: kinds.filter(({ onlyConnected }) => !onlyConnected),
    isShownAlone: (object, scope) =>
      read("onlyConnected", object, ({ onlyConnected }) =>
        typeof onlyConnected === "function" ? onlyConnected(object, scope) : undefined,
      ).includes(false),
    relationsOf: (object) => read("relate", object, ({ relate }) => relate?.(object).map(checkRelated)).flat(),
    statusOf: (object) => read("statusOf", object, ({ statusOf }) => statusOf && checkStatus(statusOf(object))).at(-1),
    shortStatusOf: (object) =>
      read("shortStatusOf", object, ({ shortStatusOf }) => checkText(shortStatusOf?.(object))).at(-1),
    detailOf: (object) => read("detailOf", object, ({ detailOf }) => checkText(detailOf?.(object))).at(-1),
    expectsOf: (object) => {
      const expected = read("expects", object, ({ expects }) => expects && checkExpectations(expects(object)));
      const expectedOn = (side: "before" | "after"): ResourceMapExpected | undefined =>
        expected.find((expectations) => expectations[side])?.[side];

      return { before: expectedOn("before"), after: expectedOn("after") };
    },
  };
};
