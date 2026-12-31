/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";
import { shortKindOf } from "./short-kind";

import type { GraphNode, ResourceGraph } from "./types";

interface FindableObject {
  readonly node: GraphNode;
  /** The kind and its letters on a bead, such as `SVC`, which are often what `kubectl` calls it. */
  readonly kinds: readonly SearchText[];
  readonly name: SearchText;
  readonly namespace: string;
}

interface SearchText {
  readonly text: string;
  readonly lowerCase: string;
}

/** The objects that can be found, by their names. */
export type ObjectIndex = readonly FindableObject[];

export interface FindableObjectsParams {
  readonly graph: ResourceGraph;
  /** The kinds that only connect others, which are never on the map. */
  readonly hiddenKinds: ReadonlySet<string>;
  /** The ids of the objects that are left out. */
  readonly excluded?: ReadonlySet<string>;
  /** The letters of the beads that the kinds give, by the keys of the kinds. */
  readonly shortNames?: ReadonlyMap<string, string>;
}

export interface FoundObjects {
  /** The first ones, with the best matches before the others. */
  readonly found: readonly GraphNode[];
  /** How many there are in all. */
  readonly count: number;
}

const collator = new Intl.Collator("en", { numeric: true });

const searchTextOf = (text: string): SearchText => ({ text, lowerCase: text.toLowerCase() });

/** All that the map knows and could show, also what is hidden, collapsed or left out now. */
export const objectIndexOf = ({ graph, hiddenKinds, excluded, shortNames }: FindableObjectsParams): ObjectIndex => {
  const kindTexts = new Map<string, readonly SearchText[]>();
  const kindTextsOf = (node: GraphNode) => {
    const key = kindKeyOf(node);
    const known = kindTexts.get(key);

    if (known) return known;

    const texts = [node.kind, shortKindOf(node.kind, shortNames?.get(key))].map(searchTextOf);

    kindTexts.set(key, texts);

    return texts;
  };

  return [...graph.nodes.values()]
    .filter((node) => !hiddenKinds.has(kindKeyOf(node)) && !excluded?.has(node.id))
    .sort(
      (a, b) =>
        collator.compare(a.name, b.name) ||
        collator.compare(a.kind, b.kind) ||
        collator.compare(a.namespace ?? "", b.namespace ?? "") ||
        collator.compare(a.id, b.id),
    )
    .map((node) => ({
      node,
      kinds: kindTextsOf(node),
      name: searchTextOf(node.name),
      namespace: (node.namespace ?? "").toLowerCase(),
    }));
};

/** How well a word fits, from the best on. */
const ranks = { whole: 0, start: 1, startOfPart: 2, inside: 3, namespace: 4 };

/** A part of a name starts after a sign, such as the `api` of `web-api`, and one of a kind with a capital. */
const rankIn = ({ text, lowerCase }: SearchText, word: string): number | undefined => {
  let index = lowerCase.indexOf(word);

  if (index < 0) return undefined;
  if (index === 0) return lowerCase.length === word.length ? ranks.whole : ranks.start;

  for (; index > 0; index = lowerCase.indexOf(word, index + 1)) {
    if (text[index] !== lowerCase[index] || !/[a-z0-9]/i.test(text[index - 1])) return ranks.startOfPart;
  }

  return ranks.inside;
};

/**
 * How well an object fits all of the words. Each has to be in its kind, its name or its namespace. The namespace alone
 * is not enough: it only tells objects of the same name apart, and would otherwise find everything in it.
 */
const rankOf = ({ kinds, name, namespace }: FindableObject, words: readonly string[]): number | undefined => {
  let sum = 0;
  let isNamed = false;

  for (const word of words) {
    const best = Math.min(...[...kinds, name].map((text) => rankIn(text, word) ?? Number.POSITIVE_INFINITY));

    if (best <= ranks.inside) isNamed = true;
    else if (!namespace.includes(word)) return undefined;

    sum += Math.min(best, ranks.namespace);
  }

  return isNamed ? sum : undefined;
};

/** The objects that fit a text such as `deploy web`, or `pod/web` as `kubectl` prints it. Without a text, all of them. */
export const findObjects = (index: ObjectIndex, text: string, limit: number): FoundObjects => {
  const words = text
    .toLowerCase()
    .split(/[\s/]+/)
    .filter(Boolean);

  if (words.length === 0) return { found: index.slice(0, limit).map(({ node }) => node), count: index.length };

  /** Those of each rank stay in the order of the index, so nothing has to be sorted with each key. */
  const byRank: GraphNode[][] = [];
  let count = 0;

  for (const object of index) {
    const rank = rankOf(object, words);

    if (rank === undefined) continue;

    count += 1;
    byRank[rank] ??= [];
    if (byRank[rank].length < limit) byRank[rank].push(object.node);
  }

  return { found: byRank.flat().slice(0, limit), count };
};
