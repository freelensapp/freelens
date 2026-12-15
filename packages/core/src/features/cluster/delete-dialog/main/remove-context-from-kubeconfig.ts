/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isDeepStrictEqual } from "node:util";
import * as jsYaml from "js-yaml";
import { isMap, isScalar, isSeq, parseDocument, Scalar, stringify } from "yaml";

import type { Node, Pair, YAMLMap, YAMLSeq } from "yaml";

interface Edit {
  start: number;
  end: number;
  text: string;
}

export interface RemoveContextFromKubeconfigOptions {
  contextName: string;
  newCurrentContext?: string;
}

const isBlank = (text: string) => /^[ \t]*$/.test(text);

const findPair = (map: YAMLMap, key: string) =>
  map.items.find((pair): pair is Pair<Node, Node | null> => isScalar(pair.key) && pair.key.value === key);

const cannotEdit = (reason: string) => new Error(`the kubeconfig cannot be changed in place: ${reason}`);

/**
 * The entry of a block sequence: from the start of the line of its `-` to the
 * end of the line its value ends on.
 */
function removeBlockEntry(source: string, entry: Node): Edit {
  const [valueStart, valueEnd] = entry.range ?? [];

  if (valueStart === undefined || valueEnd === undefined) {
    throw cannotEdit("an entry of contexts has no position");
  }

  let indicator = valueStart - 1;

  while (indicator >= 0 && /\s/.test(source[indicator])) {
    indicator -= 1;
  }

  const lineStart = source.lastIndexOf("\n", indicator - 1) + 1;

  if (source[indicator] !== "-" || !isBlank(source.slice(lineStart, indicator))) {
    throw cannotEdit("an entry of contexts does not start a line of its own");
  }

  let end = valueEnd;

  if (source[end - 1] !== "\n") {
    const lineEnd = source.indexOf("\n", end);

    end = lineEnd === -1 ? source.length : lineEnd + 1;
  }

  return { start: lineStart, end, text: "" };
}

/**
 * The entry of a flow sequence, with the comma after it, or the one before it
 * when it is the last one.
 */
function removeFlowEntry(source: string, entry: Node): Edit {
  const [valueStart, valueEnd] = entry.range ?? [];

  if (valueStart === undefined || valueEnd === undefined) {
    throw cannotEdit("an entry of contexts has no position");
  }

  let start = valueStart;
  let end = valueEnd;

  while (end < source.length && (source[end] === " " || source[end] === "\t")) {
    end += 1;
  }

  if (source[end] === ",") {
    end += 1;

    while (end < source.length && (source[end] === " " || source[end] === "\t")) {
      end += 1;
    }
  } else {
    end = valueEnd;

    let before = start - 1;

    while (before >= 0 && (source[before] === " " || source[before] === "\t")) {
      before -= 1;
    }

    if (source[before] === ",") {
      start = before;
    }
  }

  return { start, end, text: "" };
}

function removeContexts(source: string, root: YAMLMap, contextName: string): Edit[] {
  const pair = findPair(root, "contexts");

  if (!pair || !isSeq(pair.value)) {
    return [];
  }

  const contexts = pair.value as YAMLSeq<unknown>;
  const removed = contexts.items.filter((entry): entry is YAMLMap => isMap(entry) && entry.get("name") === contextName);

  if (removed.length === 0) {
    return [];
  }

  if (contexts.flow) {
    return removed.map((entry) => removeFlowEntry(source, entry));
  }

  const edits = removed.map((entry) => removeBlockEntry(source, entry));

  // A block sequence with no entries would read as `null`, which is not a list of contexts.
  if (removed.length === contexts.items.length) {
    const keyEnd = (pair.key as Scalar).range?.[1];
    const colon = keyEnd === undefined ? -1 : source.indexOf(":", keyEnd);

    if (keyEnd === undefined || colon === -1 || !isBlank(source.slice(keyEnd, colon))) {
      throw cannotEdit("the key of contexts has no position");
    }

    edits.push({ start: colon + 1, end: colon + 1, text: " []" });
  }

  return edits;
}

function setCurrentContext(source: string, root: YAMLMap, newCurrentContext: string): Edit[] {
  const pair = findPair(root, "current-context");
  const value = pair?.value;

  if (isScalar(value) && value.value === newCurrentContext) {
    return [];
  }

  const scalar = new Scalar(newCurrentContext);

  if (isScalar(value) && (value.type === Scalar.QUOTE_SINGLE || value.type === Scalar.QUOTE_DOUBLE)) {
    scalar.type = value.type;
  }

  const text = stringify(scalar, { lineWidth: 0 }).trimEnd();

  if (!pair) {
    const end = root.range?.[1] ?? source.length;
    const newline = source.includes("\r\n") ? "\r\n" : "\n";
    const separator = end === 0 || source[end - 1] === "\n" ? "" : newline;

    return [{ start: end, end, text: `${separator}current-context: ${text}${newline}` }];
  }

  const [start, end] = value?.range ?? [];

  if (start === undefined || end === undefined) {
    throw cannotEdit("the value of current-context has no position");
  }

  // `current-context:` with no value has an empty range right after the colon.
  return [{ start, end, text: start === end ? ` ${text}` : text }];
}

function applyEdits(source: string, edits: Edit[]) {
  const sorted = [...edits].sort((left, right) => left.start - right.start || left.end - right.end);
  let result = "";
  let position = 0;

  for (const { start, end, text } of sorted) {
    result += source.slice(position, Math.max(position, start)) + text;
    position = Math.max(position, end);
  }

  return result + source.slice(position);
}

function expectedKubeconfig(source: string, { contextName, newCurrentContext }: RemoveContextFromKubeconfigOptions) {
  const expected = { ...(jsYaml.load(source) as Record<string, unknown>) };

  if (Array.isArray(expected.contexts)) {
    expected.contexts = expected.contexts.filter(
      (context: unknown) => (context as { name?: unknown } | null)?.name !== contextName,
    );
  }

  if (newCurrentContext !== undefined) {
    expected["current-context"] = newCurrentContext;
  }

  return expected;
}

/**
 * Removes the entries of `contexts` named `contextName` from the text of a
 * kubeconfig, and sets `current-context` to `newCurrentContext` when it is
 * given. Everything else in the text stays as it is: comments, the order of
 * keys and entries, the style, and the fields no model of a kubeconfig knows.
 *
 * The text is read again after the change, and throws rather than return a
 * kubeconfig that differs in anything else than the context removed and the
 * current context set.
 */
export function removeContextFromKubeconfig(source: string, options: RemoveContextFromKubeconfigOptions): string {
  const document = parseDocument(source);

  if (document.errors.length > 0) {
    throw cannotEdit(document.errors[0].message);
  }

  if (!isMap(document.contents)) {
    throw cannotEdit("it is not a mapping");
  }

  const root = document.contents as YAMLMap;
  const edits = removeContexts(source, root, options.contextName);

  if (options.newCurrentContext !== undefined) {
    edits.push(...setCurrentContext(source, root, options.newCurrentContext));
  }

  const result = applyEdits(source, edits);
  let written: unknown;

  try {
    written = jsYaml.load(result);
  } catch (error) {
    throw cannotEdit(String(error));
  }

  if (!isDeepStrictEqual(written, expectedKubeconfig(source, options))) {
    throw cannotEdit("the change would affect more than the context");
  }

  return result;
}
