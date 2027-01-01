/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Bundles the declaration tree emitted by `tsc -p tsconfig.dts.generated.json`
// (see `dist-types/`) into a single self-contained `dist/extension-api.d.ts`.
// The declarations already exist, so `rolldown-plugin-dts` only bundles them
// (`dtsOnly`, with a declaration as the entry) and never runs a compiler of its
// own.
//
// The emitted declarations keep bare `@freelensapp/*` specifiers exactly as
// written in the sources. Those packages are private workspace packages in v2
// and must be inlined into the bundle, so this config maps every workspace
// package specifier (including subpath exports like `@freelensapp/core/main`)
// to its emitted `.d.ts` path. Anything else (react, mobx, electron, ...)
// stays an external type import.
//
// Every external import has to be declared by this package, in `dependencies`
// or `peerDependencies`, either itself or through its `@types/` package. An
// extension compiles with `skipLibCheck`, so an import that does not resolve in
// its tree silently becomes `any` instead of an error, and nothing in the
// monorepo notices, where every such package happens to be installed. The
// `declared-externals` plugin fails the build on any that is not. A subpath
// counts as its package (`react/jsx-runtime` is `react`).
//
// The same plugin fails the build on any dependency on Node: an import of a
// builtin (`node:fs`, or a bare `fs`) or a `/// <reference types="node" />`,
// which is how a declaration names Node's global types. Renderer code gets no
// guarantee of Node, so the API declaration must not reference it. When this
// fails, the likely cause is `rolldown-plugin-dts` no longer tree-shaking a
// namespace import that a declaration names only by qualified name, which it
// does from 0.28.8: without that, it keeps every member of
// `@freelensapp/utilities` in the bundle, the Node-bound ones `Common.Util`
// leaves out included, together with their `node:` imports.
//
// It also fails the build on an import of `type-fest`. The helper types the
// declaration names come from the copy of type-fest in `@freelensapp/type-fest`,
// a private package inlined like the others, because a dependency would impose the
// compiler options and floors of each type-fest major on every extension. An
// import of the package from a workspace source would bring it back.
//
// A declaration file of the sources, such as that copy, is input of the tsc
// program rather than output, so `dist-types/` has no copy of it. A relative
// import an emitted declaration makes of one is resolved to the file in the
// sources (`declarationSourceFor`).

import { existsSync, readFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { defineConfig, VERSION } from "rolldown";
import { parseAst } from "rolldown/parseAst";
import { dts } from "rolldown-plugin-dts";
import { enumerateWorkspaceEntries } from "./scripts/workspace-entries.mjs";

const packageRoot = import.meta.dirname;
const repoRoot = path.resolve(packageRoot, "../..");
const outRoot = path.join(packageRoot, "dist-types");

/** Maps a bare specifier ("@freelensapp/core/main") to an emitted .d.ts path. */
const workspaceAliases = new Map();

for (const [specifier, sourcePath] of enumerateWorkspaceEntries(repoRoot)) {
  workspaceAliases.set(specifier, path.join(outRoot, path.relative(repoRoot, sourcePath)).replace(/\.tsx?$/, ".d.ts"));
}

// Style and asset imports survive declaration emit as side-effect imports
// (e.g. `import "./components/app.scss"` in core's renderer library); they
// carry no types and are resolved to an empty module. Its id ends in `.d.ts`
// so that the dts plugin takes it for a declaration like the others.
const assetModule = /\.(s?css|svg|png|jpg|ttf|woff2?|eot)$|\?(raw|worker)$/;
const emptyModuleId = "\0empty-asset-module.d.ts";

/** Whether a relative specifier resolves to a file at `base`, as the dts plugin would resolve it. */
const resolvesAt = (base) =>
  [base, `${base}.d.ts`, path.join(base, "index.d.ts")].some((candidate) => existsSync(candidate));

/**
 * The declaration file in the sources that a relative import of an emitted
 * declaration means, when tsc emitted no file for it because it is a
 * declaration file of the sources itself. `undefined` when there is none.
 */
const declarationSourceFor = (source, importer) => {
  if (!source.startsWith(".") || !importer?.startsWith(`${outRoot}${path.sep}`)) {
    return undefined;
  }

  const emitted = path.resolve(path.dirname(importer), source);

  if (resolvesAt(emitted)) {
    return undefined;
  }

  const inSources = path.join(repoRoot, path.relative(outRoot, emitted));

  return [`${inSources}.d.ts`, path.join(inSources, "index.d.ts")].find((candidate) => existsSync(candidate));
};

const workspaceDtsAlias = {
  name: "workspace-dts-alias",

  // `pre`, ahead of the dts plugin's own `pre` resolver: that one prefers its
  // own resolution through node_modules, which would take a workspace
  // specifier to the package's sources instead of their emitted declarations.
  resolveId: {
    order: "pre",

    handler(source, importer) {
      const aliased = workspaceAliases.get(source) ?? declarationSourceFor(source, importer);

      if (aliased) {
        return aliased;
      }

      if (assetModule.test(source)) {
        return emptyModuleId;
      }

      if (source.startsWith("@freelensapp/")) {
        this.warn(`no emitted declaration mapped for workspace specifier "${source}"; leaving it external`);
      }

      return null;
    },
  },

  load(id) {
    if (id === emptyModuleId) {
      return "export {};";
    }

    return null;
  },
};

const manifest = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
const declaredPackages = new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.peerDependencies ?? {}),
]);

/** Maps a bare specifier to its package: "react/jsx-runtime" to "react". */
const packageOf = (specifier) => {
  const segments = specifier.split("/");

  return specifier.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0];
};

/** "react" to "@types/react", "@scope/name" to "@types/scope__name". */
const typesPackageOf = (packageName) => `@types/${packageName.replace(/^@/, "").replace("/", "__")}`;

const isDeclared = (specifier) => {
  const packageName = packageOf(specifier);

  return declaredPackages.has(packageName) || declaredPackages.has(typesPackageOf(packageName));
};

const isBareSpecifier = (id) => !id.startsWith(".") && !path.isAbsolute(id) && !id.startsWith("\0");

const external = (id) => isBareSpecifier(id) && !workspaceAliases.has(id);

/** AST nodes whose `source` names a module the declaration depends on. */
const moduleReferences = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
  "TSImportType",
]);

/** Every module specifier a declaration imports, re-exports or names in an `import("…")` type. */
const referencedSpecifiers = (code) => {
  const specifiers = new Set();

  const visit = (node) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
    } else if (node !== null && typeof node === "object") {
      if (moduleReferences.has(node.type) && typeof node.source?.value === "string") {
        specifiers.add(node.source.value);
      }

      Object.values(node).forEach(visit);
    }
  };

  visit(parseAst(code, { lang: "dts" }));

  return specifiers;
};

const declarationChunk = /\.d\.[cm]?ts$/;

// Rolldown can put its JavaScript runtime (`__exportAll` and friends) in a
// chunk of its own, next to the declaration rather than inside it. No
// declaration imports it, and it does not parse as one, but it would still be
// written to `dist/`. The dts plugin does not drop it, not even with
// `dtsOnly`: it removes a runtime chunk only when a declaration imports it.
// So this plugin drops every chunk that is not a declaration, ahead of
// `declared-externals`, which parses each chunk as a declaration.
const declarationsOnly = {
  name: "declarations-only",

  generateBundle(_options, bundle) {
    for (const [fileName, output] of Object.entries(bundle)) {
      if (output.type === "chunk" && !declarationChunk.test(fileName)) {
        delete bundle[fileName];
      }
    }
  },
};

/** A `/// <reference types="node" />` directive, which pulls in `@types/node` wherever the file goes. */
const nodeTypesReference = /^\/\/\/\s*<reference\s+types\s*=\s*["']node["']/m;

// Checked against the generated bundle rather than everything `external` saw:
// the inlined workspace declarations import more than the API surface reaches
// (winston, node-pty, ...), and tree-shaking drops those imports together with
// the declarations that used them. The bundle is parsed rather than read off
// the chunk's `imports`, because the dts plugin leaves an external
// `import("…")` type inline where it found it instead of hoisting it into an
// import statement, so it never shows up there.
const declaredExternals = {
  name: "declared-externals",

  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
    const referenced = new Set(chunks.flatMap((chunk) => [...referencedSpecifiers(chunk.code)]));
    const externals = [...referenced].filter(isBareSpecifier).sort();
    const builtins = externals.filter((specifier) => isBuiltin(specifier));

    if (chunks.some((chunk) => nodeTypesReference.test(chunk.code))) {
      builtins.push('/// <reference types="node" />');
    }

    if (builtins.length > 0) {
      this.error(
        "the API declaration must not depend on Node, but it references:\n" +
          builtins.map((specifier) => `  ${specifier}`).join("\n") +
          "\nA likely cause is rolldown-plugin-dts no longer tree-shaking a namespace import" +
          " referenced only by qualified name (fixed in 0.28.8), which lets the Node-bound" +
          " members of @freelensapp/utilities that Common.Util leaves out into the bundle.",
      );
    }

    const vendored = externals.filter((specifier) => packageOf(specifier) === "type-fest");

    if (vendored.length > 0) {
      this.error(
        "the API declaration must not import type-fest, but it references:\n" +
          vendored.map((specifier) => `  ${specifier}`).join("\n") +
          "\nImport the type from @freelensapp/type-fest, which carries a copy of the type-fest types the API" +
          " uses; a type it lacks is added to that copy (see the README.md of that package).",
      );
    }

    const undeclared = externals.filter((specifier) => !isDeclared(specifier));

    if (undeclared.length > 0) {
      this.error(
        "the declaration imports packages that package.json declares in neither dependencies nor peerDependencies," +
          " by themselves or through their @types/ package:\n" +
          undeclared.map((specifier) => `  ${specifier}`).join("\n"),
      );
    }
  },
};

const readManifest = (manifestPath) => JSON.parse(readFileSync(manifestPath, "utf8"));

// The catalog's rolldown follows the one that vite and electron-vite pin, so
// the declaration and the application build with the same bundler from a
// single copy. A rolldown that Vite does not pin can break the application
// build without failing it; see "Rolldown Follows Vite" in AGENTS.md.
const rolldownFollowsVite = {
  name: "rolldown-follows-vite",

  buildStart() {
    const requireFromApp = createRequire(path.join(repoRoot, "freelens/package.json"));
    const mismatches = [];

    for (const bundler of ["vite", "electron-vite"]) {
      const bundlerManifestPath = requireFromApp.resolve(`${bundler}/package.json`);
      const bundlerManifest = readManifest(bundlerManifestPath);
      const theirs = readManifest(createRequire(bundlerManifestPath).resolve("rolldown/package.json")).version;

      if (theirs !== VERSION) {
        mismatches.push(
          `  ${bundler} ${bundlerManifest.version} pins rolldown ${bundlerManifest.dependencies.rolldown} and builds with ${theirs}`,
        );
      }
    }

    if (mismatches.length > 0) {
      this.error(
        `the declaration builds with rolldown ${VERSION}, but the application does not:\n` +
          mismatches.join("\n") +
          "\nKeep rolldown in the catalog of pnpm-workspace.yaml on the version that vite and electron-vite build" +
          " with, and run pnpm dedupe; move it to a new minor only together with a vite that pins that minor.",
      );
    }
  },
};

export default defineConfig({
  input: {
    "extension-api": path.join(outRoot, "packages/extensions/src/extension-api.d.ts"),
  },
  output: {
    dir: path.join(packageRoot, "dist"),
    format: "es",
  },
  external,
  plugins: [
    rolldownFollowsVite,
    workspaceDtsAlias,
    // No generator runs on declaration input, but the plugin still picks one
    // up front, and with TypeScript 7 installed it picks `tsgo`, which refuses
    // to start without a tsconfig. Oxc needs none.
    dts({ dtsOnly: true, generator: "oxc", tsconfig: false }),
    declarationsOnly,
    declaredExternals,
  ],
});
