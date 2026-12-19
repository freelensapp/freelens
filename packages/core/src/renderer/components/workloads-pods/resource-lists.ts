/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * A map of resource names to quantities, as `requests`, `limits` and `allocatedResources` are.
 */
export type ResourceList = Partial<Record<string, string>>;

const quantityRegex =
  /^(?<number>[+-]?(?:\d+\.?\d*|\.\d+))(?:(?<exponent>[eE][+-]?\d+)|(?<suffix>[KMGTPE]i|[numkMGTPE]))?$/;

const suffixes: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 2 ** 10,
  Mi: 2 ** 20,
  Gi: 2 ** 30,
  Ti: 2 ** 40,
  Pi: 2 ** 50,
  Ei: 2 ** 60,
};

/**
 * The value of a Kubernetes quantity (`500m`, `1.5`, `128Mi`, `1e3`), or `undefined` when it is
 * not one.
 */
export function parseQuantity(quantity: string): number | undefined {
  const groups = quantityRegex.exec(quantity.trim())?.groups;

  if (!groups) {
    return undefined;
  }

  const { number, exponent, suffix } = groups;

  if (exponent) {
    return Number(`${number}${exponent}`);
  }

  return Number(number) * (suffix ? suffixes[suffix] : 1);
}

function sameQuantity(left: number, right: number) {
  return Math.abs(left - right) <= 1e-9 * Math.max(Math.abs(left), Math.abs(right));
}

function sumOf(lists: (ResourceList | undefined)[]) {
  const sums = new Map<string, number | string>();

  for (const list of lists) {
    for (const [name, quantity] of Object.entries(list ?? {})) {
      if (quantity === undefined) {
        continue;
      }

      const value = parseQuantity(quantity);
      const sum = sums.get(name);

      sums.set(name, value === undefined || typeof sum === "string" ? quantity : (sum ?? 0) + value);
    }
  }

  return sums;
}

/**
 * Whether two resource lists hold the same quantities, whatever their notation: `0.5` is `500m`,
 * and `1Gi` is `1073741824`. A resource that only one of them names counts as a difference, unless
 * its quantity is zero. The quantities of `expected` are added up, so a list of the requests and
 * one of the overhead of a Pod compare with what the node allocated to the Pod.
 */
export function sameResourceLists(
  expected: ResourceList | undefined | (ResourceList | undefined)[],
  actual: ResourceList | undefined,
) {
  const left = sumOf(Array.isArray(expected) ? expected : [expected]);
  const right = sumOf([actual]);

  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const leftValue = left.get(name) ?? 0;
    const rightValue = right.get(name) ?? 0;

    if (typeof leftValue === "string" || typeof rightValue === "string") {
      if (leftValue !== rightValue) {
        return false;
      }
    } else if (!sameQuantity(leftValue, rightValue)) {
      return false;
    }
  }

  return true;
}
