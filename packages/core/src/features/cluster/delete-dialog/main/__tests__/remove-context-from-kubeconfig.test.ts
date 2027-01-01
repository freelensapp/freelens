/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { removeContextFromKubeconfig } from "../remove-context-from-kubeconfig";

describe("removeContextFromKubeconfig", () => {
  it("removes an entry of a sequence indented under its key, with its inline comment", () => {
    expect(
      removeContextFromKubeconfig(
        `contexts:
  - name: some-context # inline
    context:
      cluster: some-cluster
      user: some-user
  - name: some-other-context
    context: {cluster: some-cluster, user: some-user}
`,
        { contextName: "some-context" },
      ),
    ).toBe(`contexts:
  - name: some-other-context
    context: {cluster: some-cluster, user: some-user}
`);
  });

  it("removes every entry with the name of the context", () => {
    expect(
      removeContextFromKubeconfig(
        `contexts:
- name: some-context
- name: some-other-context
- name: some-context
`,
        { contextName: "some-context" },
      ),
    ).toBe(`contexts:
- name: some-other-context
`);
  });

  it("removes an entry whose value starts on the line after its dash", () => {
    expect(
      removeContextFromKubeconfig(
        `contexts:
-
  name: some-context
- name: some-other-context
`,
        { contextName: "some-context" },
      ),
    ).toBe(`contexts:
- name: some-other-context
`);
  });

  it("writes an empty list when the last context of a block sequence is removed", () => {
    expect(
      removeContextFromKubeconfig(
        `contexts: # all of them
- name: some-context
  context: {cluster: some-cluster, user: some-user}
current-context: some-context
`,
        { contextName: "some-context" },
      ),
    ).toBe(`contexts: [] # all of them
current-context: some-context
`);
  });

  it("removes the first, a middle and the last entry of a flow sequence", () => {
    const contents = (names: string[]) => `contexts: [${names.map((name) => `{name: ${name}}`).join(", ")}]\n`;

    expect(removeContextFromKubeconfig(contents(["a", "b", "c"]), { contextName: "a" })).toBe(contents(["b", "c"]));
    expect(removeContextFromKubeconfig(contents(["a", "b", "c"]), { contextName: "b" })).toBe(contents(["a", "c"]));
    expect(removeContextFromKubeconfig(contents(["a", "b", "c"]), { contextName: "c" })).toBe(contents(["a", "b"]));
    expect(removeContextFromKubeconfig(contents(["a"]), { contextName: "a" })).toBe(contents([]));
  });

  it("keeps a comment between the entries of a flow sequence", () => {
    expect(
      removeContextFromKubeconfig(
        `contexts: [{name: a}, # about b
  {name: b}, {name: c}]
`,
        { contextName: "b" },
      ),
    ).toBe(`contexts: [{name: a}, # about b
  {name: c}]
`);
  });

  it("keeps the line endings of the file", () => {
    expect(
      removeContextFromKubeconfig("contexts:\r\n- name: a\r\n- name: b\r\ncurrent-context: a\r\n", {
        contextName: "a",
        newCurrentContext: "b",
      }),
    ).toBe("contexts:\r\n- name: b\r\ncurrent-context: b\r\n");
  });

  it("quotes a current context that would not read as a string otherwise", () => {
    expect(
      removeContextFromKubeconfig("contexts:\n- name: a\n- name: '1.0'\ncurrent-context: a\n", {
        contextName: "a",
        newCurrentContext: "1.0",
      }),
    ).toBe("contexts:\n- name: '1.0'\ncurrent-context: \"1.0\"\n");
  });

  it("sets a current context that has no value", () => {
    expect(
      removeContextFromKubeconfig("contexts:\n- name: a\n- name: b\ncurrent-context:\nkind: Config\n", {
        contextName: "a",
        newCurrentContext: "b",
      }),
    ).toBe("contexts:\n- name: b\ncurrent-context: b\nkind: Config\n");
  });

  it("adds a current context that is missing", () => {
    expect(
      removeContextFromKubeconfig("contexts:\n- name: a\n- name: b", { contextName: "a", newCurrentContext: "b" }),
    ).toBe("contexts:\n- name: b\ncurrent-context: b\n");
  });

  it("keeps the file as it is when it has no such context", () => {
    const contents = "# nothing to do\ncontexts: [{name: b}] # here\n";

    expect(removeContextFromKubeconfig(contents, { contextName: "a" })).toBe(contents);
  });

  it("refuses to remove a context another part of the file refers to", () => {
    expect(() =>
      removeContextFromKubeconfig(
        `contexts:
- &a {name: a, context: {cluster: c, user: u}}
- name: b
copy: *a
`,
        { contextName: "a" },
      ),
    ).toThrow("the kubeconfig cannot be changed in place");
  });

  it("refuses a file that is not a mapping", () => {
    expect(() => removeContextFromKubeconfig("- name: a\n", { contextName: "a" })).toThrow(
      "the kubeconfig cannot be changed in place: it is not a mapping",
    );
  });
});
