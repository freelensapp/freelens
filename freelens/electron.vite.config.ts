/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Faithful translation of freelens/webpack/{main,renderer,vars}.ts to
// electron-vite.
//
// Differences from the webpack setup that are intentional:
//
// - Workspace @freelensapp/* packages are bundled from TypeScript source
//   (Phase 2, single transpilation shot) instead of being externalized and
//   consumed from dist/. Everything else in dependencies stays external in
//   the main process, like webpack-node-externals did.
// - The renderer keeps nodeIntegration (plan §1); runtimeRequireExternalsPlugin
//   (below) rewrites `electron` and node builtin imports to runtime require()
//   calls, replacing the webpack `node-commonjs` externals hook. The old
//   externals regex (byline, js-yaml, tar, ...) is dropped: those are plain JS
//   packages and are simply bundled.
// - monaco-editor-webpack-plugin is replaced by MonacoEnvironment.getWorker
//   with module workers (packages/core/src/renderer/monaco/setup-monaco-environment.ts).
// - CopyPlugin for @freelensapp/core fonts is dropped: the fonts are now
//   reached through the source app.scss, so Vite emits them as assets.
// - fork-ts-checker / CircularDependencyPlugin are out of the bundler
//   (plan D1); type-checking is a separate `tsc --noEmit` step.
//
// NOTE: generating sourcemaps for the unminified ~21 MB renderer bundle can
// exceed Node's default heap; run with NODE_OPTIONS=--max-old-space-size=8192
// if the build aborts with an out-of-memory error.

import { readFileSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/postcss";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import { standardDecorators } from "../scripts/vite-plugin-standard-decorators.mjs";

const require = createRequire(import.meta.url);

const root = dirname(fileURLToPath(import.meta.url));
const buildDir = resolve(root, "static", "build"); // == webpack vars.buildDir

// Dev-server port for `electron-vite dev`. The Freelens proxy's dev static-file
// route (packages/core/src/main/routes/files/development.injectable.ts)
// proxies renderer requests here, exactly as it did to the webpack dev server
// before; both sides read the same environment variable.
const devServerPort = Number(process.env.FREELENS_DEV_SERVER_PORT) || 9191;

// `electron-vite dev` starts Electron with this process's environment. When the
// shell runs inside an Electron app such as VS Code, it carries
// ELECTRON_RUN_AS_NODE, and Electron then starts as plain Node with no `app`.
// The variable has to be removed rather than emptied: on Windows Electron
// treats an empty value as set.
delete process.env.ELECTRON_RUN_AS_NODE;

// Resolve NODE_ENV the same way the old webpack `mode` did
// (isDevelopment = process.env.NODE_ENV === "development"): anything other than
// an explicit "development" is a production build. `pnpm build:dev` sets
// NODE_ENV=development while still running `electron-vite build`, so this keys
// off NODE_ENV rather than electron-vite's command/mode.
const nodeEnv = process.env.NODE_ENV === "development" ? "development" : "production";

const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf-8")) as {
  dependencies: Record<string, string>;
};

// Workspace packages resolve to .ts sources (Phase 2), so they must be
// bundled rather than externalized.
const workspacePackages = Object.keys(packageJson.dependencies).filter((name) => name.startsWith("@freelensapp/"));

// CommonJS dependencies that must be bundled into the ESM main process
// because Node cannot consume them as externals at runtime:
// - @ogre-tools/*: webpack-bundled CJS whose exports are defined via
//   Object.defineProperty getters; cjs-module-lexer cannot detect them, so
//   named imports fail at ESM link time ("Named export ... not found").
// Bundling lets Vite resolve the named exports and default interop at build
// time, sidestepping runtime ESM resolution.
const bundledCjsPackages = ["@ogre-tools/injectable", "@ogre-tools/fp", "@ogre-tools/injectable-extension-for-mobx"];

// Rewrite the packaged main bundle's single merged `electron` import from a
// named import into a default import + destructure.
//
// `electron` stays external, and the ESM main bundle (D2/D3, formats: ["es"])
// emits `import { app, ipcRenderer, ... } from "electron"`. In the main
// process Electron's ESM `electron` module only exposes the *main-process*
// named exports; renderer-only names (e.g. `ipcRenderer`) are absent, so a
// static named import throws at link time:
//   SyntaxError: The requested module 'electron' does not provide an export
//   named 'ipcRenderer'.
// Shared code imports those names to branch on the current process
// (`const channel = ipcRenderer ? ... : ...`), relying on them being
// `undefined` in main — exactly how the old CommonJS build behaved. Turning
// the import into `import electron from "electron"; const { ipcRenderer } =
// electron;` restores that: missing names resolve to `undefined` at runtime
// instead of failing at link time.
function rewriteElectronNamedImportsPlugin() {
  const electronImportRe = /import\s*\{([^}]*)\}\s*from\s*(["'])electron\2;?/g;

  return {
    name: "freelens:rewrite-electron-named-imports",
    renderChunk(code: string) {
      let changed = false;

      const out = code.replace(electronImportRe, (match: string, specifiers: string) => {
        changed = true;

        const bindings = specifiers
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => {
            // `foo as bar` in an import becomes `foo: bar` in a destructure.
            const alias = /^(.+?)\s+as\s+(.+)$/.exec(s);
            return alias ? `${alias[1]}: ${alias[2]}` : s;
          })
          .join(", ");

        // Keep the original line count so the chunk sourcemap stays aligned.
        const newlines = "\n".repeat((match.match(/\n/g) ?? []).length);

        return `import electron from "electron"; const { ${bindings} } = electron;${newlines}`;
      });

      return changed ? { code: out, map: null } : null;
    },
  };
}

// Resolve `electron` and Node builtins to runtime require() shims for the
// renderer.
//
// The renderer keeps nodeIntegration (plan §1), so `electron` and the Node
// builtins are provided by the Electron/Node runtime and must stay
// `require(...)` calls rather than being bundled as browser modules. This
// replaces vite-plugin-electron-renderer, whose shims enumerate a module's
// exports with `Object.getOwnPropertyNames` — which, for a builtin whose
// require() returns a *function* (e.g. `require("events")` is the EventEmitter
// constructor), includes the non-enumerable function intrinsics `prototype`,
// `length` and `name`. A `prototype` named export then makes Rollup's
// CJS-interop helper `getAugmentedNamespace` (used by any bundled CommonJS
// consumer, e.g. the browserified readable-stream) redefine a function's
// non-configurable `prototype`, crashing the renderer at startup with
//   Uncaught TypeError: Cannot redefine property: prototype
//
// Mirroring freelens-example-extension/build/global-externals.js, this plugin
// instead emits explicit named exports discovered with `Object.keys`
// (enumerable own keys only — never `prototype`/`length`/`name`), so the module
// graph is fully static and deterministic. See that file for the history behind
// dropping the introspection-shim approach (intermittent MISSING_EXPORT builds).
const nodeBuiltins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

// Names to re-export from the runtime `require("electron")`. Renderer-process
// APIs resolve to real objects; main/utility-process APIs resolve to `undefined`
// in the renderer (shared code imports them and branches on their presence, as
// the old CommonJS build did). `require("electron")` returns a path string at
// build time, so these cannot be introspected and are listed explicitly, as
// vite-plugin-electron-renderer did.
const electronApiNames = [
  // Renderer-process modules
  "contextBridge",
  "crashReporter",
  "ipcRenderer",
  "nativeImage",
  "shell",
  "webFrame",
  "webUtils",
  "deprecate",
  // Main/utility-process modules (undefined in the renderer)
  "app",
  "autoUpdater",
  "BaseWindow",
  "BrowserView",
  "BrowserWindow",
  "clipboard",
  "contentTracing",
  "desktopCapturer",
  "dialog",
  "globalShortcut",
  "inAppPurchase",
  "ipcMain",
  "Menu",
  "MenuItem",
  "MessageChannelMain",
  "MessagePortMain",
  "nativeTheme",
  "net",
  "netLog",
  "Notification",
  "parentPort",
  "powerMonitor",
  "powerSaveBlocker",
  "protocol",
  "pushNotifications",
  "safeStorage",
  "screen",
  "session",
  "ShareMenu",
  "systemPreferences",
  "TouchBar",
  "Tray",
  "utilityProcess",
  "View",
  "webContents",
  "WebContentsView",
  "webFrameMain",
];

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// The Node builtins of the renderer bundle, checked at the end of the
// production build.
//
// The type check and Biome's noNodejsModules look at some of our own files
// only: not at npm packages, not at the other workspace packages, and not at
// our files without a context segment in their path. Every builtin the
// renderer imports resolves to a virtual module of
// runtimeRequireExternalsPlugin, so the importers of those modules that are
// left in the output are the modules that bring Node into the renderer. Two
// lists in scripts/ check them:
//
// - renderer-node-packages.jsonc: the npm packages among the importers of any
//   builtin. It may only shrink, as the legacy lists of the type check do.
// - renderer-forbidden-builtins.jsonc: the builtins no module may import at
//   all, a file of our own or a package's. It may only grow, as builtins leave
//   the renderer.
//
// The plugin of every worker bundle reports here too, and the renderer's own
// plugin, whose bundle is generated after its workers, checks them all.
const rendererNodePackagesFile = resolve(root, "../scripts/renderer-node-packages.jsonc");
const rendererForbiddenBuiltinsFile = resolve(root, "../scripts/renderer-forbidden-builtins.jsonc");

type ModuleGraph = {
  getModuleIds(): Iterable<string>;
  getModuleInfo(id: string): { importers: readonly string[]; dynamicImporters: readonly string[] } | null;
};
type OutputBundle = Record<string, { type: string; modules?: Record<string, { renderedLength: number }> }>;

// JSONC: drop comments outside strings, then trailing commas.
function parseJsonc(text: string) {
  const withoutComments = text.replace(
    /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (_match, string?: string) => string ?? "",
  );

  return JSON.parse(withoutComments.replace(/,(\s*[\]}])/g, "$1"));
}

// The package a module of node_modules belongs to, undefined for our own files.
function packageOf(id: string) {
  const path = id.replaceAll("\\", "/");
  const at = path.lastIndexOf("/node_modules/");

  if (at < 0) {
    return undefined;
  }

  const [scope, name] = path.slice(at + "/node_modules/".length).split("/");

  return scope.startsWith("@") ? `${scope}/${name}` : scope;
}

// A path relative to the root of the repository, with forward slashes.
function repositoryPathOf(id: string) {
  return relative(resolve(root, ".."), id).replaceAll("\\", "/");
}

// The builtin a specifier names, without `node:` and without a subpath:
// "node:path/posix" → "path".
function builtinBaseOf(spec: string) {
  return spec.replace(/^node:/, "").split("/")[0];
}

// The builtins of scripts/renderer-forbidden-builtins.jsonc, each named once,
// without `node:` and without a subpath, so that it covers every spelling.
function readRendererForbiddenBuiltins() {
  const file = repositoryPathOf(rendererForbiddenBuiltinsFile);
  const listed: unknown = parseJsonc(readFileSync(rendererForbiddenBuiltinsFile, "utf-8"));
  const invalid = Array.isArray(listed)
    ? listed.filter((name) => typeof name !== "string" || !builtinModules.includes(name) || name.includes("/"))
    : [listed];

  if (invalid.length > 0) {
    throw new Error(
      `${file} must be an array of Node builtins without the node: prefix and without a subpath; invalid: ${invalid
        .map((name) => JSON.stringify(name))
        .join(", ")}`,
    );
  }

  return new Set(listed as string[]);
}

function rendererNodeCheck() {
  // Package name → importer chain of one of its builtin imports.
  const found = new Map<string, string>();
  // File of our own or package name → importer chain of one of its imports of
  // a forbidden builtin.
  const forbidden = new Map<string, string>();
  let forbiddenBuiltins: Set<string> | undefined;

  return {
    collect(graph: ModuleGraph, bundle: OutputBundle, isBuiltin: (id: string) => string | undefined) {
      const rendered = new Set<string>();

      for (const output of Object.values(bundle)) {
        for (const [id, module] of Object.entries(output.modules ?? {})) {
          if (module.renderedLength > 0) {
            rendered.add(id);
          }
        }
      }

      const renderedImporters = (id: string) => {
        const info = graph.getModuleInfo(id);

        return [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])].filter((importer) =>
          rendered.has(importer),
        );
      };

      // The shortest chain of rendered importers from `id` up to a file of our
      // own, as "own file → package → … → builtin".
      const chainOf = (id: string, builtin: string) => {
        if (!packageOf(id)) {
          return `${repositoryPathOf(id)} → ${builtin}`;
        }

        const previous = new Map<string, string | undefined>([[id, undefined]]);
        const queue = [id];
        let own: string | undefined;

        for (let next = queue.shift(); next !== undefined && !own; next = queue.shift()) {
          for (const importer of renderedImporters(next)) {
            if (previous.has(importer)) continue;
            previous.set(importer, next);
            if (!packageOf(importer)) {
              own = importer;
              break;
            }
            queue.push(importer);
          }
        }

        const steps: string[] = [];

        for (let step = own ?? id; step !== undefined; step = previous.get(step)) {
          const name = packageOf(step) ?? repositoryPathOf(step);
          if (steps.at(-1) !== name) steps.push(name);
        }

        return [...(own ? [] : ["(no file of our own)"]), ...steps, builtin].join(" → ");
      };

      forbiddenBuiltins ??= readRendererForbiddenBuiltins();

      for (const id of graph.getModuleIds()) {
        const builtin = isBuiltin(id);

        if (!builtin) continue;

        // A forbidden builtin counts even when tree shaking dropped its module
        // because nothing uses what it exports: every module of the bundle
        // that imports it is reported, used or not, whatever other modules do.
        const isForbidden = forbiddenBuiltins.has(builtinBaseOf(builtin));

        if (!isForbidden && !rendered.has(id)) continue;

        for (const importer of renderedImporters(id)) {
          const name = packageOf(importer);

          if (name && !found.has(name) && rendered.has(id)) {
            found.set(name, chainOf(importer, builtin));
          }

          // One chain per file of our own, and one per package.
          const module = name ?? repositoryPathOf(importer);

          if (isForbidden && !forbidden.has(module)) {
            forbidden.set(module, chainOf(importer, builtin));
          }
        }
      }
    },
    verify() {
      const listed = new Set<string>(parseJsonc(readFileSync(rendererNodePackagesFile, "utf-8")));
      const file = repositoryPathOf(rendererNodePackagesFile);
      const problems: string[] = [];

      if (forbidden.size > 0) {
        problems.push(
          `Modules in the renderer bundle that import a Node builtin forbidden by ${repositoryPathOf(rendererForbiddenBuiltinsFile)}:`,
          ...[...forbidden.values()].sort().map((chain) => `  ${chain}`),
          "Move the work to main, or use what the renderer has instead of the builtin. Do not remove the builtin from the list.",
        );
      }

      const unlisted = [...found.keys()].filter((name) => !listed.has(name)).sort();
      const stale = [...listed].filter((name) => !found.has(name)).sort();

      if (unlisted.length > 0) {
        problems.push(
          `npm packages in the renderer bundle that import a Node builtin and are not on ${file}:`,
          ...unlisted.map((name) => `  ${name}: ${found.get(name)}`),
          "Move the work to main, or use something that does not need Node. Do not add the package to the list.",
        );
      }

      if (stale.length > 0) {
        problems.push(
          `npm packages on ${file} that no longer import a Node builtin in the renderer bundle; remove them from the list:`,
          ...stale.map((name) => `  ${name}`),
        );
      }

      if (problems.length > 0) {
        throw new Error(problems.join("\n"));
      }
    },
  };
}

const rendererNode = rendererNodeCheck();

// In the production build, "collect" adds the npm packages of the bundle that
// import a builtin, and the modules that import a forbidden one, to
// rendererNode, as the workers do; "verify" also compares them with the lists,
// in the renderer's own bundle, after its workers.
function runtimeRequireExternalsPlugin(check?: "collect" | "verify") {
  const PREFIX = "\0freelens-runtime-external:";
  const namedExportsCache = new Map<string, string[]>();

  // Enumerable own export names of a builtin, computed once in the build's Node
  // process. Object.keys skips a function's non-configurable `prototype` (the
  // root of the getAugmentedNamespace crash) as well as `length`/`name`.
  const builtinNamedExports = (spec: string) => {
    const bare = spec.startsWith("node:") ? spec.slice(5) : spec;
    let names = namedExportsCache.get(bare);
    if (!names) {
      names = [];
      try {
        const mod = require(bare);
        if (mod && (typeof mod === "object" || typeof mod === "function")) {
          names = Object.keys(mod).filter(
            (name) => name !== "default" && name !== "__esModule" && IDENTIFIER_RE.test(name),
          );
        }
      } catch {
        // Not requireable at build time; the default export shim still works.
      }
      namedExportsCache.set(bare, names);
    }
    return names;
  };

  let isBuild = false;

  return {
    name: "freelens:runtime-require-externals",
    enforce: "pre" as const,
    config(_config: unknown, env: { command: string }) {
      isBuild = env.command === "build";
      // Keep Vite's dep pre-bundler (esbuild) from trying to resolve these as
      // browser modules; excluded ids stay external and reach resolveId below.
      return { optimizeDeps: { exclude: ["electron", ...nodeBuiltins] } };
    },
    resolveId(id: string) {
      if (id === "electron" || id.startsWith("electron/") || nodeBuiltins.has(id)) {
        return PREFIX + id;
      }
      return null;
    },
    load(id: string) {
      if (!id.startsWith(PREFIX)) return null;
      const spec = id.slice(PREFIX.length);

      // Look up `require` off the runtime global through a computed property so
      // the bundler cannot recognise a static require() call. Under Vite 8
      // (rolldown) a plain `require(spec)` — even behind a `const _r_ = require`
      // alias — is re-resolved back into this same virtual module, yielding a
      // self-referential module whose exports are all undefined. Consumers then
      // crash with "Class extends value undefined" (e.g. minipass extending
      // EventEmitter from `node:events`). Rollup (Vite 7) left the call alone,
      // hence the regression.
      const requireExpr = `globalThis[${JSON.stringify("require")}](${JSON.stringify(spec)})`;

      // Node builtins in the production build (rolldown): emit a CommonJS module
      // so `require("fs")` and friends return the real, MUTABLE runtime module
      // object. Modules like graceful-fs monkey-patch their `require("fs")`
      // result (`fs.close = ...`); an ESM shim's named exports become read-only
      // namespace bindings, which rolldown's `__toCommonJS` reconstruction turns
      // into getter-only properties, so the monkey-patch throws "Cannot set
      // property close ... which has only a getter". A real `module.exports`
      // passes the runtime object through untouched, and `import { x } from "fs"`
      // still works via rolldown's CommonJS→ESM interop.
      //
      // The dev server (Vite native ESM) does NOT do that interop: a consumer's
      // `import { Buffer } from "node:buffer"` against a `module.exports = ...`
      // module fails at runtime ("does not provide an export named 'Buffer'").
      // So in dev, emit real ESM named exports instead. graceful-fs works there
      // because Vite's dev interop hands it a mutable object.
      if (isBuild && spec !== "electron" && !spec.startsWith("electron/")) {
        return { code: `module.exports = ${requireExpr};`, moduleSideEffects: false };
      }

      // ESM shim: dev-mode Node builtins, and `electron` in every mode.
      // `require("electron")` returns a path string at build time, so its
      // exports cannot be introspected — hence the explicit `electronApiNames`
      // list — whereas builtins are introspected with `Object.keys` (enumerable
      // own keys only, never `prototype`/`length`/`name`).
      const lines = [`const _m_ = ${requireExpr};`, `export default (_m_?.default ?? _m_);`];

      if (spec === "electron") {
        for (const name of electronApiNames) {
          lines.push(`export const ${name} = _m_[${JSON.stringify(name)}];`);
        }
      } else if (!spec.startsWith("electron/")) {
        for (const name of builtinNamedExports(spec)) {
          lines.push(`export const ${name} = _m_[${JSON.stringify(name)}];`);
        }
      }

      return { code: lines.join("\n"), moduleSideEffects: false };
    },
    generateBundle(this: ModuleGraph, _options: unknown, bundle: OutputBundle) {
      if (!check || !isBuild || nodeEnv !== "production") return;

      rendererNode.collect(this, bundle, (id) => {
        const spec = id.startsWith(PREFIX) ? id.slice(PREFIX.length) : undefined;

        return spec && nodeBuiltins.has(spec) ? spec : undefined;
      });

      if (check === "verify") {
        rendererNode.verify();
      }
    },
  };
}

// Modules of monaco-editor that Freelens does not use, replaced with empty
// modules: the language services of TypeScript and JavaScript, CSS and HTML,
// whose modes and workers take some 14 MB of the package, and the LSP client.
// Syntax highlighting of those languages is a separate language definition and
// stays. The host's Monaco is shared with extensions, so its `typescript`,
// `css`, `html` and `lsp` are empty for them too, as the host-provided
// singletons of docs/extensions/api.md say.
const monacoModulesLeftOut = [
  "esm/vs/languages/features/typescript/register.js",
  "esm/vs/languages/features/css/register.js",
  "esm/vs/languages/features/html/register.js",
  "esm/external/monaco-lsp-client/out/index.js",
];

function monacoModulesLeftOutPlugin() {
  const found = new Set<string>();
  let isBuild = false;

  const plugin = {
    name: "freelens:monaco-modules-left-out",
    enforce: "pre" as const,
    load(id: string) {
      const path = id.replace(/\?.*$/, "").replaceAll("\\", "/");
      const module = monacoModulesLeftOut.find((suffix) => path.endsWith(`/monaco-editor/${suffix}`));

      if (!module) {
        return null;
      }

      found.add(module);

      return { code: "export {};", moduleSideEffects: false };
    },
  };

  return {
    ...plugin,
    config(_config: unknown, env: { command: string }) {
      isBuild = env.command === "build";

      // The dev server pre-bundles monaco-editor, which the plugins of the
      // build do not see, so that development behaves as the build.
      return { optimizeDeps: { rolldownOptions: { plugins: [plugin] } } };
    },
    buildEnd() {
      // A newer monaco-editor may move these modules: the build fails rather
      // than ship them again unnoticed.
      const missing = monacoModulesLeftOut.filter((module) => !found.has(module));

      if (isBuild && missing.length > 0) {
        throw new Error(`monaco-editor no longer has ${missing.join(", ")}: update monacoModulesLeftOut`);
      }
    },
  };
}

// Set the renderer's public base path for the packaged build.
//
// The packaged app loads the renderer from the Freelens proxy web root
// (https://renderer.freelens.app:<port>/), while the built assets live under
// static/build/. So the production HTML must reference assets with an absolute
// "/build/" prefix — exactly what webpack's publicPath "/build/" produced. The
// prod file route (packages/core/src/main/routes/files/production.injectable.ts)
// serves /build/... from static/build/..., whereas a relative "./" base would
// resolve to /assets/... at the web root and 404 as static/assets/....
//
// electron-vite's renderer preset force-sets base to "./" for the production
// build (it assumes file:// loading), so this plugin must run with
// `enforce: "post"` to override that after the preset's config hook. In the dev
// server the base stays "./" (== root), which the dev file route
// (development.injectable.ts) relies on, so only the build is overridden.
function rendererBuildBasePlugin(base: string) {
  return {
    name: "freelens:renderer-build-base",
    enforce: "post" as const,
    config(_config: unknown, env: { command: string }) {
      if (env.command === "build") {
        return { base };
      }
    },
  };
}

export default defineConfig({
  main: {
    plugins: [
      standardDecorators(),
      externalizeDepsPlugin({ exclude: [...workspacePackages, ...bundledCjsPackages] }),
      rewriteElectronNamedImportsPlugin(),
    ],
    // Unlike the renderer (a browser target, where Vite bakes in
    // process.env.NODE_ENV automatically), electron-vite does not define
    // process.env.NODE_ENV for the Node main target. Without this the packaged
    // main bundle keeps `process.env.NODE_ENV || "development"` verbatim and,
    // launched with NODE_ENV unset, resolves to "development" — so the static
    // file route proxies to the dev server (127.0.0.1:9191) and the app crashes
    // with ECONNREFUSED. Baking the value in replaces webpack's `mode`-driven
    // DefinePlugin.
    define: {
      "process.env.NODE_ENV": JSON.stringify(nodeEnv),
    },
    build: {
      outDir: buildDir,
      emptyOutDir: false,
      minify: false, // matches webpack optimization.minimize: false
      sourcemap: true,
      // D2/D3 (Phase 3): ESM main output; `"type": "module"` in package.json
      // makes Electron load the emitted static/build/main.js as ESM.
      lib: { entry: resolve(root, "src/main/index.ts"), formats: ["es"] },
      rollupOptions: {
        output: {
          entryFileNames: "main.js",
          // The fault-signal guard has to run before any dependency listens to
          // the fault signals (src/common/fault-signal-guard.ts). An ES module
          // evaluates its imports before its own body, and the bundle keeps
          // its dependencies as external imports, so a guard inlined into
          // main.js would run after them. In a chunk of its own it is the
          // first import of main.js, and runs first.
          codeSplitting: {
            groups: [
              {
                name: "fault-signal-guard",
                test: /[\\/]src[\\/]common[\\/](install-)?fault-signal-guard\.ts$/,
              },
            ],
          },
        },
      },
    },
  },
  renderer: {
    root: resolve(root, "src/renderer"),
    plugins: [
      // Oxc cannot lower standard decorators, so standardDecorators() does
      // it first; @vitejs/plugin-react v6 then runs its dev-only
      // react-refresh pass through Oxc on the lowered code.
      standardDecorators(),
      react(),
      runtimeRequireExternalsPlugin("verify"),
      rendererBuildBasePlugin("/build/"),
      monacoModulesLeftOutPlugin(),
    ],
    server: {
      // Same serving architecture as the webpack dev server it replaces: the
      // app window always loads through the Freelens proxy, which forwards to
      // this port (see development.injectable.ts). HMR websockets bypass the
      // proxy and connect straight to 127.0.0.1, like webpack's
      // client.webSocketURL did.
      host: "127.0.0.1",
      port: devServerPort,
      strictPort: true,
      allowedHosts: [".freelens.app"],
      hmr: {
        protocol: "ws",
        host: "127.0.0.1",
        port: devServerPort,
      },
    },
    css: {
      // D11: port the Tailwind PostCSS plugin from the old webpack pipeline
      // (packages/core/webpack/renderer.ts ran sass-loader -> postcss-loader
      // with @tailwindcss/postcss -> css-loader). Vite handles the sass step
      // via sass-embedded on its own, but the PostCSS plugin must be
      // registered explicitly; without it the `@import "tailwindcss"`,
      // `@config` and `@apply` directives used across the core SCSS are left
      // unprocessed and Tailwind utilities emit no CSS.
      postcss: {
        plugins: [tailwindcss()],
      },
      // D11: preserve CSS Modules scoped names; code accesses kebab-case
      // keys, so no localsConvention. auto: /\.module\./ is Vite's default.
      modules: { generateScopedName: "[name]__[local]--[hash:base64:5]" },
    },
    worker: {
      // Monaco workers are instantiated as module workers (verified working
      // in the Electron renderer, see #1718). Reapply the runtime-require
      // externals so a worker that pulls in a Node builtin gets the same shim.
      format: "es",
      plugins: () => [runtimeRequireExternalsPlugin("collect")],
    },
    build: {
      outDir: buildDir,
      emptyOutDir: false,
      minify: false,
      sourcemap: true,
      // Leave `require("<node-builtin>")` calls in bundled CommonJS deps
      // untouched, so at runtime (nodeIntegration) they return the real, shared,
      // mutable Node builtin instead of a Rollup CJS-interop wrapper.
      //
      // Without this, @rollup/plugin-commonjs routes a CJS `require("fs")`
      // through getAugmentedNamespace, which returns a per-consumer object whose
      // properties are getter-only. graceful-fs then monkeypatches it
      // (`fs.close = ...`) and throws:
      //   Uncaught TypeError: Cannot set property close of #<Object> which has
      //   only a getter
      // The same wrapper path is what made a bundled readable-stream crash on a
      // builtin's non-configurable `prototype`. Keeping builtin requires literal
      // matches the old webpack `electron-renderer` target and lets patches like
      // graceful-fs mutate the one real fs the whole app shares. ESM `import`s of
      // builtins still go through runtimeRequireExternalsPlugin above.
      commonjsOptions: {
        ignore: (id) => nodeBuiltins.has(id),
      },
      rollupOptions: {
        input: resolve(root, "src/renderer/index.html"),
      },
    },
  },
});
