/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/** The kinds whose objects are known by their names alone, as their lists carry their contents. */
export type NamedKind = "ConfigMap" | "Secret";

/** The names of the objects of a kind in one namespace. */
export interface NameList {
  readonly kind: NamedKind;
  readonly namespace: string;
}

export const keyOfNameList = ({ kind, namespace }: NameList) => `${kind}/${namespace}`;

/**
 * What main tells a frame about a list: the names once it has listed them, each one that comes or goes after that, or
 * that the names are not known. It never tells more than names, whatever the cluster answers.
 */
export type NameListEvent =
  | { readonly type: "listed"; readonly names: readonly string[] }
  | { readonly type: "added" | "deleted"; readonly name: string }
  | { readonly type: "failed" };

/** One line of the stream that main sends to a frame. */
export type NameListMessage = NameList & NameListEvent;

/**
 * A GET opens the stream of a follower, which stays open until the frame closes it. A POST with the lists sets what the
 * stream tells about, in place of what it was before.
 */
export const objectNamesPath = "/object-names";

/** Reads a body with a JSON value on each line, as it comes. It cancels the body when the caller stops reading. */
export async function* readJsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();

      // A line without its end was cut off.
      if (done) return;

      const lines = (buffered + decoder.decode(value, { stream: true })).split("\n");

      buffered = lines.pop() ?? "";

      for (const line of lines) {
        if (line.trim()) yield JSON.parse(line);
      }
    }
  } finally {
    // It rejects with what failed the body, which the caller has got already.
    reader.cancel().catch(() => {});
  }
}
