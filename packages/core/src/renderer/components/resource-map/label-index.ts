/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

export type Labels = Readonly<Partial<Record<string, string>>>;

/** Objects by their namespace and each of their labels. */
export class LabelIndex {
  private readonly byLabel = new Map<string, { object: KubeObject; labels: Labels }[]>();

  add(object: KubeObject, labels: Labels = {}) {
    for (const [key, value] of Object.entries(labels)) {
      const label = `${object.getNs()}/${key}=${value}`;
      const entries = this.byLabel.get(label);

      if (entries) entries.push({ object, labels });
      else this.byLabel.set(label, [{ object, labels }]);
    }
  }

  select(namespace: string | undefined, selector: Labels): KubeObject[] {
    const entries = Object.entries(selector);

    if (entries.length === 0) return [];

    // The rarest label leaves the fewest objects to compare.
    const [candidates] = entries
      .map(([key, value]) => this.byLabel.get(`${namespace}/${key}=${value}`) ?? [])
      .sort((a, b) => a.length - b.length);

    return candidates
      .filter(({ labels }) => entries.every(([key, value]) => labels[key] === value))
      .map(({ object }) => object);
  }
}
