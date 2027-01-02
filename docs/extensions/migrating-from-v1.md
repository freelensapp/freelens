# Migrating extensions to Freelens v2

Freelens v2 breaks compatibility with the v1 extension API on purpose. This
guide is for authors of third-party extensions moving from v1 to v2.

It is the developer-facing half of the v2 extension specification. The
normative half — what the host guarantees, and what happens when a guarantee is
violated — is [`docs/extensions/api.md`](./api.md), with the
binary side in [`docs/extensions/binaries.md`](./binaries.md). Where this
guide says "the host does X", that document says why and what breaks otherwise.

Every v1 namespace path that moved or was removed is listed in the
[v1→v2 rename table](#v1v2-rename-table), with a link to the section that
explains the replacement.

How an extension is built, type-checked, tested and released is up to its
author, and outside the contract; this guide says what each of them has to
achieve, not how to wire it up. The reference template for those patterns —
the bundler configuration, the type-check programs, the test setup and the CI
workflows — is
[freelens-example-extension](https://github.com/freelensapp/freelens-example-extension).
Start from it rather than rediscovering them.

To port with a coding agent, the `freelens` plugin of Claude Code in this
repository has the
[`port-extension-to-v2`](../../plugins/freelens/skills/port-extension-to-v2/SKILL.md)
skill, in the [Agent Skills](https://agentskills.io/specification) format,
which other agents read too:

```sh
claude plugin marketplace add freelensapp/freelens --sparse .claude-plugin plugins
claude plugin install freelens@freelens
```

The skill holds the workflow of the port and follows this guide, which it links
to for every API change; it does not replace it. For a new extension, the
[`create-extension`](../../plugins/freelens/skills/create-extension/SKILL.md)
skill of the same plugin starts one from a copy of the template.

## Step one: bump `engines.freelens`

Before anything else:

```json
{ "engines": { "freelens": "^2.0.0" } }
```

**Until you do this, the host refuses your extension at discovery and the rest
of your work is invisible.** The gate is not advisory: `extensionApiVersion`
comes from the application version, so an extension declaring
`engines.freelens: "^1.6.2"` yields the range `>=1.6.0 <2.0.0-0`, which 2.0.0
does not satisfy. Every extension published for v1 is `isCompatible: false` on
v2 without a line of code being written.

## What changed, and why

- **ESM-first.** The application main process, renderer, and the extension API
  are all ES modules. A **main** entry may be authored as ESM or CommonJS —
  both are accepted, and both load from a real file path. A **renderer** entry
  is ESM, and the host loads it by URL from a privileged scheme rather than
  from disk.
- **No package manager is involved.** An extension vendors or bundles
  everything it needs apart from what the host provides, so installing one is
  downloading a tarball and extracting it. There are no dependencies to
  resolve, which is why the dependency rules below are rules rather than
  suggestions — nothing will hoist a missing package into place for you.
- **One published package.** `@freelensapp/extensions` is the only published
  package. Every other `@freelensapp/*` package is `private` and is consumed by
  the app as TypeScript source. Extensions must not depend on internal
  `@freelensapp/*` packages directly.
- **Runtime-global API.** The app assigns the API object to a global at startup
  in each process:

  ```ts
  // main process   (freelens/src/main/index.ts)
  globalThis.FreelensExtensionApi = { Common, Main, ...mainExtensionApiSingletons };
  // renderer       (freelens/src/renderer/index.ts)
  globalThis.FreelensExtensionApi = { Common, Renderer, ...rendererExtensionApiSingletons };
  ```

  The host-provided libraries ride on that same object, next to the
  namespaces — see below.

  `@freelensapp/extensions` is a thin shim that re-exports that global. At
  runtime the members resolve to the global whether your bundle inlines the
  shim or marks it external.

## Import changes

The import specifier is unchanged — you still import from
`@freelensapp/extensions`:

```ts
import { Common, Main, Renderer } from "@freelensapp/extensions";
```

What changed is what those names resolve to at runtime:

- In the **main** process, `Common` and `Main` are defined; `Renderer` is
  `undefined`.
- In the **renderer**, `Common` and `Renderer` are defined; `Main` is
  `undefined`.

Only touch the namespace for the process your code runs in — this matches v1
behaviour, where a `Main`-only extension entrypoint never reached renderer APIs.
The published types still expose the full surface (`Common` / `Main` /
`Renderer`) so authoring against all three in a single-package extension keeps
type-checking, even though the wrong-process namespace is `undefined` at
runtime.

## `package.json` for an extension

- Set `engines.freelens` to `^2.0.0` (see [Step one](#step-one-bump-enginesfreelens)).
- Declare `@freelensapp/extensions` in **`devDependencies`**. Freelens installs
  no dependencies of an extension — the installer only extracts your tarball —
  so whatever your code needs at runtime and the host does not provide must
  already be in your bundle. The package provides the types and a small shim
  that reads the host's runtime global, and your bundler inlines that shim.
- Author your main entry as ESM or CommonJS. If you ship ESM, set
  `"type": "module"` (or use `.mjs`). Your renderer entry must be ESM.
- Do not add any other `@freelensapp/*` package as a dependency — they are
  private in v2 and are not published.
- Add **`electron`** as a `devDependency` for its types, at the version the
  host runs. It is an _optional_ peer of `@freelensapp/extensions`: a required
  `>=43.0.0` peer would be installed automatically at the newest Electron
  major, not the host's.

### The host-provided libraries, and how to mark them external

These module ids must resolve to the host's instance rather than to a copy in
your bundle. You declare them in **`devDependencies`** — for compilation only —
and your bundler rewrites the bare id to a property of the host's global:

| Module id           | Global                                 |
| ------------------- | -------------------------------------- |
| `react`             | `FreelensExtensionApi.React`           |
| `react-dom`         | `FreelensExtensionApi.ReactDom`        |
| `react/jsx-runtime` | `FreelensExtensionApi.ReactJsxRuntime` |
| `mobx`              | `FreelensExtensionApi.Mobx`            |
| `mobx-react`        | `FreelensExtensionApi.MobxReact`       |
| `monaco-editor`     | `FreelensExtensionApi.MonacoEditor`    |

The global names follow a mechanical rule — strip the scope, split on `-`, `/`
and `.`, upper-case each segment — so a bundler plugin can _derive_ each name
instead of being handed a map. Note `ReactDom`, not `ReactDOM`.

Declare a listed package also when you never import it yourself but use a host
component whose props name its types. **`monaco-editor` is the one to watch.**
`Renderer.Component.MonacoEditor` takes its `options`, and the arguments of
`onChange` and its other callbacks, from `monaco-editor`'s types, and
`@freelensapp/extensions` declares `monaco-editor` only as an optional peer, so
nothing installs it for you. Without it in your `devDependencies`, those props
are `any`, and the type check does not say so, because `skipLibCheck` hides the
import that does not resolve. An extension that renders `MonacoEditor` declares
`monaco-editor` at the version the host runs, as it does `react` and `mobx`.

**Each process publishes the set it has.** The renderer publishes the whole
table; the main process publishes `Mobx` and nothing else, because a code editor
and a DOM renderer have no place in a process with no window. Map
in your main entry point only what main publishes — the rest is `undefined`
there, and marking it external gets you no error, only a later surprise.

Everything else may be bundled freely: `chart.js`, `react-select`, `conf`,
`immer`, `rfc6902`, and a dependency-injection library of your own
(see [Dependency injection](#dependency-injection-bundle-your-own)). A bundled
`react-select` still gets the host's React, because that copy's own
`import "react"` is rewritten too.

`@freelensapp/extensions` does not depend on `type-fest`. The helper types its
signatures use are exported as `Common.Types.PartialDeep`, `ReadonlyDeep`,
`RequireAtLeastOne`, `RequireExactlyOne`, `SetRequired`, `JsonValue` and
`ValueOf` (see
[C5](./api.md#commontypes-names-the-helper-types-of-the-signatures)); type a
patch as `Common.Types.PartialDeep<Renderer.K8sApi.Pod>`. An extension that
imports `type-fest` itself, for another type or because it relied on the
package arriving with `@freelensapp/extensions`, declares it in its own
`devDependencies`.

Two ids that **leave** the v1 externals map, and both fail at runtime rather
than at build time if you keep them:

- **`@freelensapp/extensions`** — mapped in v1, when it was a fat re-export of
  core. The v2 package is a thin shim that already reads the global, so
  bundling it is correct.
- **`react-router-dom`** — no longer part of the host. Mapping it now yields
  `undefined`.

If your v1 build used a Vite or Rolldown plugin that rewrote these ids to
`global.React` and friends, keep the plugin and change the target: the host
publishes them on `globalThis.FreelensExtensionApi`, not as top-level globals.
The v1 top-level globals are gone. What put them there was webpack's
`libraryTarget: "global"`, which assigned each process entry's exports onto
`global`; electron-vite emits an app bundle for the renderer and an ESM library
bundle for main, and neither assigns anything to `globalThis`. Nothing is a
top-level global in v2, in either process.

## React version (host-provided, must match majors)

Freelens v2 ships **React 19**. React is **host-provided**: the running app
publishes a single React instance on `globalThis.FreelensExtensionApi`, and
extensions must render through that shared instance.

There is no `Renderer.React` and no `Renderer.ReactDOM`. React reaches you
through the externals map in
[the section above](#the-host-provided-libraries-and-how-to-mark-them-external).

- **Do not bundle your own React.** Two copies of React in the same renderer
  break the [Rules of Hooks](https://react.dev/warnings/invalid-hook-call-warning):
  any hook (including those inside host components you render) throws an
  "invalid hook call" at runtime. This fails only at runtime, not at build
  time, so it is easy to miss.
- Declare `react`, `react-dom` and `@types/react*` as **`devDependencies`** and
  mark them external. Not peer dependencies: a peer range would still install a
  real React into your tree for your bundler to find, which is the mistake this
  is trying to prevent. The `@freelensapp/extensions` types pin the React 19
  major, so authoring against them keeps type-checking honest.
- Keep those devDependencies at the versions the host runs.
  `@freelensapp/extensions` declares `react`, `react-dom`, `@types/react` and
  `@types/react-dom` as optional peers, so its declaration compiles against your
  copies and your package manager reports a version outside the host's range.
  pnpm does that as a warning; set `strictPeerDependencies: true` to make it fail
  the install.
- **A v1 extension starts from React 17.** Freelens 1.x ran React 17, so a v1
  extension was type-checked against `@types/react` 17, and it moves two majors
  to 19, because host-provided React and any React the extension bundles must
  share the same major (see the invalid-hook-call trap above). Extensions
  relying on host-provided React move with the host once their devDependencies
  are at 19; extensions that bundled their own React need a matching bump.
  React 18 and 19 removed long-deprecated APIs (for example `ReactDOM.render` /
  `findDOMNode` and legacy string refs), so audit for those while upgrading.

Two changes between the React 17 and 19 types fail the type check of most v1
extensions. Neither changes what the host renders:

- **`children` is no longer implicit.** The React 17 types added `children` to
  the props of every component; the React 19 types accept only the props a
  component declares. Passing children to a host component whose props do not
  declare them fails with TS2322. `Renderer.Component.LinkToObject` is the
  common case: it renders its `content`, or the object's name without one, and
  never rendered its children, so drop them, or pass the text as `content`:

  ```diff
  -<LinkToObject objectRef={ref} object={object}>{ref.name}</LinkToObject>
  +<LinkToObject objectRef={ref} object={object} />
  ```

  In your own components, declare `children` in the props, or wrap them in
  `PropsWithChildren<P>`.
- **`JSX` is no longer a global namespace.** `JSX.Element` fails with TS2503;
  write `React.JSX.Element`, or `import type { JSX } from "react"`.

## Dependency injection: bundle your own

The host's dependency-injection library, `@ogre-tools/injectable` and
`@ogre-tools/injectable-react`, is **not** part of the extension API. The host
does not publish either on `FreelensExtensionApi`, the API exposes no container
and no injection token, and the host may move to another major — or another
library — in any release. A shared copy would give an extension nothing to work
with anyway: an injectable it created could not be registered in the host's
container, and it has no injectable of the host's to inject.

What to do instead:

- **Stop mapping `@ogre-tools/*` to `FreelensExtensionApi`.** Remove
  `@ogre-tools/injectable` and `@ogre-tools/injectable-react` from the externals
  of your bundler. A mapping left in place reads `undefined` at runtime, and the
  build does not warn you.
- **If your extension uses dependency injection for its own code, bundle the
  library** as an ordinary `dependency`, at whatever version you like, or use
  another library altogether. With ogre-tools, create your own container with
  `createContainer`, register your own injectables in it, and, if you use
  `withInjectables` in the renderer, wrap your components in your own
  `DiContextProvider` with that container. Your container is separate from the
  host's: it holds none of the host's injectables, and the host never reads from
  it.
- **Contribute to the host through the declarative fields** of your
  `LensExtension` subclass (see
  [Registering things: declarative fields](#registering-things-declarative-fields)),
  not through injectables. That is the only route into the host's container.

## MobX 7 and mobx-react 10 (standard decorators only)

The host provides **mobx 7** and **mobx-react 10**. An extension uses the
host's copies through the externals map, so it moves with them whatever its own
`package.json` says. MobX 7 supports only **standard (TC39) decorators**; the
legacy, `experimentalDecorators` ones are gone, and so are the namespaced
annotations:

- Compile without `"experimentalDecorators"`. An extension compiled with it
  hands the legacy call shape to mobx 7, and none of the resulting errors
  mentions decorators. Recognise them by the message:

  | Message                                                                      | Cause                                      |
  | ---------------------------------------------------------------------------- | ------------------------------------------ |
  | `TypeError: Cannot use 'in' operator to search for 'constructor' in <field>` | a legacy `@observable` field               |
  | ``[MobX] Invalid arguments for `action` ``                                   | a legacy `@action` method                  |
  | `TypeError: Reflect.ownKeys called on non-object`                            | `makeObservable(this)` without annotations |

  The first two throw while the module is evaluated, when the class is
  defined, so the extension never loads. The third throws when the class is
  first instantiated. The `action` check exists only in mobx's development
  build: under the production build, and with a legacy `@computed` in any
  build, nothing throws and the member silently stays a plain method or
  getter.
- A decorated field becomes an **auto-accessor**, and the constructor no longer
  calls `makeObservable(this)`:

  ```ts
  // v1
  class Store {
    @observable items: string[] = [];
    @observable.ref selected: Item | undefined;
    @computed get count() { return this.items.length; }
    @action add(item: string) { this.items.push(item); }

    constructor() {
      makeObservable(this);
    }
  }

  // v2
  class Store {
    @observable accessor items: string[] = [];
    @observableRef accessor selected: Item | undefined;
    @computed get count() { return this.items.length; }
    @action add(item: string) { this.items.push(item); }
  }
  ```

  **Do not drop the `accessor`.** `@observable enabled = false;` on a plain
  field still type-checks and builds, because mobx types its decorators as
  field decorators too. The development build of mobx throws
  ``Please use `@observable accessor enabled` instead of `@observable enabled` ``
  when the class is defined; the production build skips anything that is not
  an accessor and leaves the field unobservable, so nothing reacts to it, and a
  store whose `toJSON()` the host watches is never saved.

- `observable.ref`, `observable.shallow`, `observable.deep`,
  `observable.struct`, `computed.struct`, `action.bound` and `flow.bound`
  become `observableRef`, `observableShallow`, `observableDeep`,
  `observableStruct`, `computedStruct`, `actionBound` and `flowBound`; the
  `comparer.*` members become `compareIdentity`, `compareDefault`,
  `compareStructural` and `compareShallow`. All of them are named exports of
  `mobx`, and they work both as decorators and as `makeObservable` annotations.
- An auto-accessor lives on the prototype, so `toJS()`, `JSON.stringify`, spread
  and structured cloning no longer see a decorated field. A class whose
  instances are serialized, a catalog entity for example, keeps plain fields and
  annotates them with `makeObservable(this, { … })` instead.
- Your bundler has to lower standard decorators: no Node or Electron release
  runs them natively yet. See
  [Lowering standard decorators](#lowering-standard-decorators) below.
- mobx-react 10 removed `Provider`, `inject`, `MobXProviderContext`,
  `disposeOnUnmount`, `PropTypes`, `useObserver`, `useLocalStore`,
  `useAsObservableSource`, `useStaticRendering`, the batching imports and
  `observer(fn, { forwardRef: true })`. Use `React.createContext`, cleanup in
  `componentWillUnmount` or `useEffect`, `useLocalObservable`,
  `enableStaticRendering`, and `observer(React.forwardRef(…))`.
- **`this.props` of an `@observer` class component is not observable.** Its own
  `render()` may read `this.props` and `this.state`; any other derivation that
  reads them throws
  `[mobx-react] Cannot read "MyPage.props" in a reactive context, as it isn't observable`.
  That covers a `@computed` getter of the component, which could read
  `this.props` under mobx-react 7 with `makeObservable(this)`. It also covers a
  plain method the host calls from a derivation of its own: `getItems` and
  `customizeHeader` of `KubeObjectListLayout` run inside the host's computed
  values and in the render of another observer component. The type check, the
  build and unit tests outside a renderer all pass; the page crashes when it
  renders.

  Read `this.props` only in `render()`, and hand a callback the host calls the
  values it needs from there:

  ```tsx
  // v1: throws under mobx-react 10 when the host calls getItems
  @observer
  class MyPage extends React.Component<MyPageProps> {
    @computed get failed() {
      return this.props.store.items.filter((item) => item.isFailed());
    }

    render() {
      return <KubeObjectListLayout getItems={() => this.failed} /* … */ />;
    }
  }

  // v2
  @observer
  class MyPage extends React.Component<MyPageProps> {
    render() {
      const { store } = this.props;

      return <KubeObjectListLayout getItems={() => store.items.filter((item) => item.isFailed())} /* … */ />;
    }
  }
  ```

  Or make it a function component, `observer((props: MyPageProps) => …)`,
  whose props are a plain argument.

### Lowering standard decorators

The build must turn every standard decorator, and the `accessor` field it sits
on, into plain JavaScript, because the host's Node and Chromium cannot run them.
How depends on the bundler:

- **esbuild** lowers them itself. Mark decorators as unsupported, so that it
  lowers them whatever `target` says, and compile without
  `experimentalDecorators`:

  ```js
  await esbuild.build({
    // …
    supported: { decorators: false },
    tsconfigRaw: { compilerOptions: { experimentalDecorators: false } },
  });
  ```

- **Babel** lowers them with `@babel/plugin-proposal-decorators` set to
  `{ version: "2023-11" }`.
- **Vite 8, Rolldown and Vitest** transpile TypeScript with Oxc, which lowers
  only legacy decorators and passes standard ones through untouched. Add a
  plugin that runs before Oxc and hands each module with a decorator to esbuild.
  Freelens builds itself this way, with
  [`scripts/vite-plugin-standard-decorators.mjs`](../../scripts/vite-plugin-standard-decorators.mjs),
  which you may copy under the MIT license:

  ```js
  import { transform } from "esbuild";

  const typeScriptModule = /\.[cm]?tsx?$/;
  const decoratorAtLineStart = /^\s*@[A-Za-z_$]/m;

  export function standardDecorators() {
    return {
      name: "standard-decorators",
      enforce: "pre",
      async transform(code, id) {
        const path = id.split("?", 1)[0];

        if (!typeScriptModule.test(path) || path.includes("/node_modules/") || !decoratorAtLineStart.test(code)) {
          return null;
        }

        const result = await transform(code, {
          loader: path.endsWith("x") ? "tsx" : "ts",
          jsx: "preserve",
          target: "esnext",
          supported: { decorators: false },
          sourcefile: path,
          sourcemap: "external",
          tsconfigRaw: {
            compilerOptions: {
              experimentalDecorators: false,
              useDefineForClassFields: true,
              verbatimModuleSyntax: false,
            },
          },
        });

        return { code: result.code, map: result.map };
      },
    };
  }
  ```

  Add `standardDecorators()` to the `plugins` of `vite.config` (and of
  `vitest.config`, if the tests import decorated classes), and `esbuild` to your
  `devDependencies`. The plugin lowers only the decorators and leaves JSX and
  everything else to Oxc, so the rest of the build is unchanged.

A decorator that reaches the host unlowered is a syntax error when the module
is evaluated, so the extension fails to load.

## `tsconfig.json` for an extension

The bundled `extension-api.d.ts` sets these floors for consumer compilers:

- TypeScript 4.9 or newer — the declaration has `accessor` fields (on
  `ItemStore`, `KubeApi` and `LensExtension`, among others), which older
  compilers fail to parse with `TS1434: Unexpected keyword or identifier`.
  `skipLibCheck` does not help, because it skips type checking, not parsing.
  An extension that writes standard decorators itself needs TypeScript 5.0.
- `"skipLibCheck": true` — the type dependency graph is not guaranteed to be
  clean under `skipLibCheck: false`, and checking it is not your job.
- `"lib"` with `ES2024` (or newer) — the mobx types reference
  `ReadonlySetLike`, which first appears in the ES2024 lib. `DOM` and
  `DOM.Iterable` belong in the renderer's config only; see
  [Source layout](#source-layout-one-tsconfig-per-runtime-environment).

`"moduleResolution": "bundler"` (or `node16`/`nodenext`) both resolve the
package's `exports`.

The API namespaces work in type positions exactly as in v1:

```ts
import { Common, Renderer } from "@freelensapp/extensions";

const manifest: Common.PackageJson = { name: "my-extension", version: "1.0.0" };

function renderIcon(props: Renderer.Component.IconProps) {
  /* ... */
}
```

## Source layout: one tsconfig per runtime environment

An extension has code for two runtime environments in one project. The main
entry point runs in Node, under Electron; the renderer entry point runs in a
browser page, which gets no Node and no Electron
([C4](./api.md#c4-module-format-and-loading)). One `tsconfig.json`
with both the DOM lib and `@types/node` cannot tell which APIs are valid where:
`import fs from "node:fs"`, `Buffer` and `process.env` compile in renderer code,
`document` and `window` compile in main code, and the mistake shows at runtime
instead. Give each environment its own directory and its own `tsconfig.json`,
and the type checker knows which environment it is checking:

```text
tsconfig.base.json      options shared by the three configs below
src/
  main/                 main entry point:     lib ES only, types ["node"]
    tsconfig.json
  renderer/             renderer entry point: lib ES + DOM, types []
    tsconfig.json
  common/               code both entry points import: lib ES + WebWorker, types []
    tsconfig.json
```

The shared options carry the floors of the previous section, among them
`skipLibCheck`:

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "noUncheckedSideEffectImports": true,
    "noEmit": true
  }
}
```

`src/main/tsconfig.json` has Node and no DOM:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2024"],
    "types": ["node"]
  },
  "include": ["./**/*", "../common/**/*"]
}
```

`src/renderer/tsconfig.json` has the DOM and no Node:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2024", "DOM", "DOM.Iterable"],
    "types": [],
    "jsx": "react-jsx"
  },
  "include": ["./**/*", "../common/**/*"]
}
```

`src/common/tsconfig.json` has neither:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2024", "WebWorker"],
    "types": []
  },
  "include": ["./**/*"]
}
```

Type-check all three, in the script your build runs:

```json
"type:check": "tsc -p src/main && tsc -p src/renderer && tsc -p src/common"
```

Some settings here are required, and some are easy to lose:

- **`skipLibCheck: true` is required.** `extension-api.d.ts` is one declaration
  for every process. It names DOM types that the main config does not have, and
  `Main.Ipc` names the global `Electron` namespace, which only a config with
  Electron types has. Checking it under any one environment reports errors in
  the declaration, not in your code.
- **`@types/node` is yours to declare.** `"types": ["node"]` in the main config
  needs it as a development dependency of the extension. `@freelensapp/extensions`
  does not bring it, because its declaration names nothing of Node.
- **Electron types are optional in main.** Without them the `event` parameter of
  a `Main.Ipc` handler is untyped. For a typed one, add `electron` as a
  development dependency (for its types; it is never bundled) and write
  `"types": ["node", "electron"]`.
- **Write `types` and `noUncheckedSideEffectImports` explicitly.** Both values
  above are the defaults from TypeScript 6 on. An older compiler loads every
  `@types` package it finds in `node_modules`, `@types/node` included, whatever
  installed it, and does not check a side-effect import like `import "node:fs"`
  at all.
- **The split does not cover the API namespaces.** The declaration exposes
  `Main` and `Renderer` to every process, so `Main.Util.fetch` still compiles in
  renderer code and is `undefined` when it runs
  ([C2](./api.md#c2-the-runtime-global-api)). Use `Common` in
  common code.

Each entry point bundles its own copy of `src/common/`. Build the renderer for
the browser and the main entry for Node, keeping the builtins external in main
only, as
[Node and Electron in the renderer](#node-and-electron-in-the-renderer)
describes. With Vite 8 or Rolldown, building main for Node means
`platform: "node"` (`build.rolldownOptions.platform` in Vite) in the main run
only; the renderer run stays on `browser`, the default of a Vite build. A main
bundle with CommonJS in it throws when Freelens loads it otherwise, and the
build and the type check do not notice.

### What `common` may use

Common code runs in both processes, so it may use only what both have: the
ECMAScript library plus the web globals Node shares with a browser page —
`globalThis.crypto`, `TextEncoder` / `TextDecoder`, `URL` /
`URLSearchParams`, `AbortController`, `structuredClone`, and the timers
`setTimeout`, `clearTimeout` and `queueMicrotask`. Write `globalThis.` where
there is any doubt which global a name means, as for
[`crypto`](#node-and-electron-in-the-renderer). Keep a timer handle opaque: it
is a number in a browser and an object in Node, so annotating it as either
breaks the other.

That rule is checked twice, and it takes both:

- **The main and renderer configs include `src/common/`.** Compiled with main's
  settings, common code fails on the DOM; compiled with the renderer's, it fails
  on Node. What passes both is exactly what is valid in both, by construction,
  and this is the check that decides.
- **`src/common/` has its own config for the editor.** An editor gives a file
  to one config only: the nearest `tsconfig.json` that includes it. Without one
  in `src/common/`, that is whatever `tsconfig.json` sits further up the tree,
  if any, which checks common code as neither environment, or with the settings
  of both at once. The `WebWorker` lib is the closest single match: a worker has
  `crypto`, `fetch`, `URL`, `TextEncoder` and the timers, and no DOM and no
  Node. It is an approximation. `self`, `postMessage`, `location` and
  `importScripts` exist in a worker and not in Node, so the editor accepts them
  and the main program rejects them.

A config that compiles does not yet prove that it separates anything. To keep
it honest, compile a file of lines that must fail with each config, each line
under a `// @ts-expect-error`: a config that starts accepting one of them fails
with an unused directive instead. With the renderer config, for example:

```ts
// @ts-expect-error a Node builtin
export { readFileSync } from "node:fs";

// @ts-expect-error a Node global
export const buffer = Buffer.from("text");
```

Export what each line declares, so that a line cannot go on failing for the
wrong reason, such as an unused import, once the config lets its API through.

**Compile that file together with your sources**, not on its own. `types` and
`lib` alone do not keep an environment pure: a declaration file with
`/// <reference types="node" />` loads all of `@types/node` into any program
that reaches it, whatever `types` says, and one with
`/// <reference lib="dom" />` loads the DOM. Such a declaration enters a
program only when a source file imports the package it belongs to, so a file
of probes compiled alone never reaches it and goes on passing while your
renderer code compiles against Node. A config that extends the source config,
keeps its `include` and adds the probes under `files` compiles both:

```json
{
  "extends": "../src/renderer/tsconfig.json",
  "files": ["node-apis.ts"]
}
```

When one of them catches a leak, keep the leak out rather than relax the probe.
For Node in the renderer, point `typeRoots` of the renderer config at a
directory with an empty `node` package, which a reference directive resolves to
first; for the DOM in main, remove the directive from the declaration with
`pnpm patch` or your package manager's equivalent.

The in-repo fixture extension checks its own configs this way, in
[`packages/fixture-extension/environment-tests/`](../../packages/fixture-extension/environment-tests).

### Optional: lint builtin imports in the renderer

A lint rule catches builtin imports as well, independently of which config an
editor picked. With Biome, apply `noNodejsModules` to the trees that must not
import them:

```json
{
  "overrides": [
    {
      "includes": ["src/renderer/**", "src/common/**"],
      "linter": {
        "rules": {
          "correctness": {
            "noNodejsModules": "error"
          }
        }
      }
    }
  ]
}
```

It reports `node:fs` and a bare `fs` alike. It sees imports only, not
globals such as `Buffer` and `process`; the tsconfig split covers those.

## API namespace reorganization

Because compatibility is already broken, the API namespaces are reorganized
once, at this point. If your v1 extension reached into a specific
namespace path, re-check it against the current type surface; a symbol may have
moved between `Common`, `Main`, and `Renderer`.

This is what each namespace provides in v2:

| Namespace  | Members                                                                                                                                                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Common`   | `App`, `Catalog`, `Clusters`, `Credentials`, `EventBus`, `Proxy`, `Store`, `Types`, `Util`, `logger`; types `ExtensionCredentials`, `InstalledExtension`, `LensExtension`, `LensExtensionManifest`, `Logger`, `PackageJson` |
| `Main`     | `Catalog`, `Ipc`, `K8s`, `K8sApi`, `LensExtension`, `Navigation`, `Power`, `Shell`, `Util`                                                                                                                                  |
| `Renderer` | `Catalog`, `Component`, `Ipc`, `K8s`, `K8sApi`, `LensExtension`, `Navigation`, `Theme`, `Util`                                                                                                                              |

**If a symbol is not reachable through one of those, it is not reachable at
all.** Every other `@freelensapp/*` package is private and is inlined into the
bundled declaration, so there is nothing left for you to install and a type-only
import fails at module resolution with no `@types/` fallback. If you hit a
missing re-export, that is a bug in the API surface worth reporting rather than
something to work around.

### `@freelensapp/kube-object` imports move into `K8sApi`

In v1 an extension could add `@freelensapp/kube-object` to its dependencies and
import the Kubernetes spec types from it. In v2 that package is private, so
**the whole of it is re-exported from `K8sApi`** — in `Common`, `Main` and
`Renderer` alike. Drop the dependency and read the types off the namespace:

```diff
-import type { Condition, LabelSelector, LocalObjectReference } from "@freelensapp/kube-object";
+import { Renderer } from "@freelensapp/extensions";
+
+type Condition = Renderer.K8sApi.Condition;
+type LabelSelector = Renderer.K8sApi.LabelSelector;
+type LocalObjectReference = Renderer.K8sApi.LocalObjectReference;
```

Everything the package exports is there, not a curated subset: the concrete kube
objects, the shared spec vocabulary (`Affinity`, `Capabilities`, `ContainerPort`,
`Probe`, `ResourceRequirements`, `Toleration`, …), the `types/` directory, the
JSON-API guards. The same applies to the kube APIs: the option and descriptor
types that appear in their signatures — `KubeApiOptions`,
`DerivedKubeApiOptions`, `KubeObjectStoreOptions`, `KubeApiListOptions`,
`KubeApiQueryParams`, `DeleteOptions`, `PropagationPolicy`, `ResourceDescriptor`,
`IKubeWatchEvent` — are exported too, along with `parseKubeApi` and
`createKubeApiURL`. You no longer need
`ConstructorParameters<typeof Renderer.K8sApi.KubeApi>[0]` to name an options
type.

Two names to watch:

- **`KubeObjectStatus` is unchanged**: it is still the status-registration type
  you register providers against, `{ level, text, timestamp? }`. The Kubernetes
  status shape of the same name — `{ conditions?: BaseKubeObjectCondition[] }`,
  the base that `DeploymentStatus`, `JobStatus` and the rest extend — is exported
  as **`BaseKubeObjectStatus`**.
- **`Condition` and `ObjectReference` are now top-level names in `K8sApi`.** If
  you flatten the namespace anywhere — `const { Condition } = Renderer.K8sApi`,
  or a barrel that re-exports it alongside your own declarations — a local type
  of the same name now collides. This is type-only: it surfaces as a compile
  error in your extension, never as a runtime break, and renaming your own type
  or qualifying the namespace member fixes it.

### v1→v2 rename table

The table compares the **published v1 declaration** of `@freelensapp/extensions`
with the v2 one, path by path: every value and type reachable through `Common`,
`Main` and `Renderer`, and the members of the classes, interfaces and object
types among them (written `Path#member`). A v1 path that is not listed is still
there under the same name. Names that are new in v2 are not listed; the names
`K8sApi` gained are covered [above](#freelensappkube-object-imports-move-into-k8sapi),
including `BaseKubeObjectStatus` and the `Condition` and `ObjectReference`
collisions to watch for.

The comparison covers the whole surface, not only the symbols one ported
extension happened to use. The in-repo fixture extension names every v2 path
of the first table in a type position and compiles against the built
declaration, so each replacement is proven reachable under real build
conditions rather than merely present in a `.d.ts`.

#### Renamed or moved

| v1                                                                               | v2                                                                           | Notes                                                                                                                    |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `Renderer.Component.getDetailsUrl`                                               | `Renderer.Navigation.getDetailsUrl`                                          | same function                                                                                                            |
| `Renderer.Component.showDetails`                                                 | `Renderer.Navigation.showDetails`                                            | same function                                                                                                            |
| `Renderer.Theme.getActiveTheme()`                                                | `Renderer.Theme.activeTheme.get()`                                           | `activeTheme` is a mobx computed, so reading it inside a reaction tracks theme changes                                   |
| `new Main.K8sApi.ResourceStack(cluster, name)`                                   | `Main.K8sApi.createResourceStack(cluster, name)`                             | same `kubectlApplyFolder` / `kubectlDeleteFolder`; name the type as `ReturnType<typeof Main.K8sApi.createResourceStack>` |
| `new Renderer.K8sApi.ResourceStack(cluster, name)`                               | `Renderer.K8sApi.createResourceStack(cluster, name)`                         | as for `Main`                                                                                                            |
| `Renderer.Component.InputValidators.isExtensionNameInstallRegex.isMatch(value)`  | `Renderer.Component.InputValidators.isExtensionNameInstallRegex.test(value)` | the regex is a plain `RegExp` now                                                                                        |
| `Renderer.Component.InputValidators.isExtensionNameInstallRegex.captures(value)` | `Renderer.Component.InputValidators.extensionNameInstallCaptures(value)`     | same `{ name, version? } \| undefined` result                                                                            |

#### Removed

Each entry is marked _value_, _type_, _class_ (a value and a type) or _member_.

`Common`:

- `Common.Types.IpcMainEvent`, `IpcMainInvokeEvent`, `IpcRendererEvent`,
  `MenuRegistration`, `TrayMenuRegistration` (_type_) — see
  [Unused members removed](#unused-members-removed).
- `Common.Util.base64`, `isBuffer`, `isChildProcessError`, `isErrnoException`,
  `isExecException`, `isExecFileException`, `isRequestError`, `listTarEntries`,
  `openBrowser`, `openExternal`, `readFileFromTar`, `unionPATHs` (_value_) —
  see [`Util` members that need Node removed](#util-members-that-need-node-removed).
- `Common.PackageJson.Person`, `BugsLocation`, `Dependency`,
  `DirectoryLocations`, `ExportCondition`, `Exports`, `JSPMConfiguration`,
  `NonStandardEntryPoints`, `Scripts`, `TypeScriptConfiguration`,
  `WorkspaceConfig`, `WorkspacePattern`, `YarnConfiguration` (_type_) —
  `Common.PackageJson` itself stays, but no longer carries type-fest's
  namespace of the same name. Import `PackageJson` from `type-fest` in your
  own `devDependencies` if you need its members. The other type-fest helpers
  the API uses are in `Common.Types`.
- `Common.App.slackUrl` (_value_) — it was always `""`.
- `Common.InstalledExtension#isBundled`, `Common.LensExtension#isBundled`
  (_member_) — no replacement.

`Main`:

- `Main.K8sApi.forRemoteCluster` (_value_), `Main.K8sApi.IRemoteKubeApiConfig`
  (_type_) — see [`K8sApi.forRemoteCluster` removed](#k8sapiforremotecluster-removed).
- `Main.K8sApi.isAllowedResource` (_value_) — in main it always returned
  `false`. `Renderer.K8sApi.isAllowedResource`, which does answer, is unchanged
  and renderer-only.
- `Main.K8sApi.IKubeApiCluster`, `Main.K8sApi.IgnoredKubeApiOptions` (_type_) —
  both were deprecated and had no effect; drop them, and drop the ignored
  `objectConstructor`, `kind`, `isNamespaces` and `apiBase` options from what
  you pass to the `*Api` constructors.
- `Main.LensExtension#appMenus`, `Main.LensExtension#trayMenus` (_member_) — see
  [Unused members removed](#unused-members-removed).
- `Main.LensExtension#isBundled` (_member_) — no replacement.

`Renderer`:

- `Renderer.Component.List` (_value_), `ListProps`, `SearchFilter` (_type_) —
  see [`Renderer.Component.List` removed](#renderercomponentlist-removed).
- `Renderer.Component.RowProps` (_type_) — see
  [Unused members removed](#unused-members-removed).
- `Renderer.Component.NamespaceSelectBadgeNonInjected` (_value_),
  `Renderer.Component.Dependencies` (_type_) — see
  [`NamespaceSelectBadgeNonInjected` is gone with them](#namespaceselectbadgenoninjected-is-gone-with-them).
- `Renderer.Component.SliderProps`: the members it inherited from MUI's
  `SliderProps` — `sx`, `slots`, `slotProps`, `track`, `valueLabelFormat` and
  the rest, and the HTML and ARIA attributes (_member_). `SliderProps` now
  declares only `className`, `min`, `max`, `step`, `marks`, `value`,
  `disabled`, `orientation`, `valueLabelDisplay`, `onChange` and
  `onChangeCommitted`.
- `Renderer.K8sApi` store classes (_class_): `ClusterRoleBindingStore`,
  `ClusterRoleStore`, `ConfigMapStore` / `ConfigMapsStore`, `CronJobStore`,
  `CustomResourceDefinitionStore` / `CRDStore`, `CustomResourceStore` /
  `CRDResourceStore`, `DaemonSetStore`, `DeploymentStore`, `EndpointSliceStore`,
  `EndpointsStore` / `EndpointStore`, `EventStore`,
  `HorizontalPodAutoscalerStore` / `HPAStore`, `IngressClassStore`,
  `IngressStore`, `JobStore`, `LimitRangeStore` / `LimitRangesStore`,
  `NamespaceStore`, `NetworkPolicyStore`, `NodeStore` / `NodesStore`,
  `PersistentVolumeClaimStore` / `VolumeClaimStore`, `PersistentVolumeStore` /
  `PersistentVolumesStore`, `PodDisruptionBudgetStore` /
  `PodDisruptionBudgetsStore`, `PodStore` / `PodsStore`, `PriorityClassStore` /
  `PriorityClassStoreStore`, `ReplicaSetStore`, `ResourceQuotaStore` /
  `ResourceQuotasStore`, `RoleBindingStore` / `RoleBindingsStore`, `RoleStore` /
  `RolesStore`, `SecretStore` / `SecretsStore`, `ServiceAccountStore` /
  `ServiceAccountsStore`, `ServiceStore`, `StatefulSetStore`,
  `StorageClassStore`, `VerticalPodAutoscalerStore` — see
  [`Renderer.K8sApi` concrete store classes removed](#rendererk8sapi-concrete-store-classes-removed).
- `Renderer.K8sApi.forRemoteCluster` (_value_),
  `Renderer.K8sApi.IRemoteKubeApiConfig` (_type_) — see
  [`K8sApi.forRemoteCluster` removed](#k8sapiforremotecluster-removed).
- `Renderer.K8sApi.IKubeApiCluster`, `Renderer.K8sApi.IgnoredKubeApiOptions`
  (_type_) — as for `Main`.
- `Renderer.LensExtension#isBundled` (_member_) — no replacement.

## Registering things: declarative fields

Your extension contributes by **setting fields on your `LensExtension`
subclass**. The host reads them and translates each into its own registrations;
there is no registration API to call and no `Renderer.Registrations` namespace.

On `LensRendererExtension`: `globalPages`, `clusterPages`, `clusterPageMenus`,
`clusterFrameComponents`, `appPreferences`, `appPreferenceTabs`,
`entitySettings`, `statusBarItems`, `kubeObjectDetailItems`,
`kubeObjectMenuItems`, `kubeWorkloadsOverviewItems`, `commands`, `welcomeMenus`,
`catalogEntityDetailItems`, `topBarItems`, `additionalCategoryColumns`,
`customCategoryViews`, `kubeObjectHandlers`, `customResources`,
`customResourceColumns`, `resourceMaps`, `dockTabs`.

On `LensMainExtension`: `terminalShellEnvModifier`, which the host calls with
the environment of every terminal it opens. `appMenus` and `trayMenus` are gone
(see [Unused members removed](#unused-members-removed)).

On both: `protocolHandlers`, plus the `onActivate()` / `onDeactivate()` hooks.

A field you leave at its default contributes nothing, silently, so a
registration that never appears is usually a typo in a field name.

The host guards every component you register. An error one throws while it
renders replaces that component alone, with the host's error view for a page or
a panel and with nothing for a menu item, an icon, a status-bar or top-bar item,
a preference input or hint, a cluster frame component or a table cell, and the
host logs it with your extension's name, the field and the component stack.
Freelens 2.2 adds this guard: on v1 and on 2.0 and 2.1 the same error takes down
the whole window or the whole cluster view. You need no error boundary of your
own around a registered component; keep yours while your `engines.freelens`
range admits a release before 2.2. Which
component gets which, and when it renders again, is in
[C6 of the API contracts](./api.md#c6-registration-and-the-extension-instance).

A registered component is typed with the props the host renders it with. A
page component receives only `params` (`Common.Types.PageComponentProps`), a
`kubeObjectMenuItems` `MenuItem` only `object` and `toolbar`, and the
`appPreferences` `Hint` and `Input` and a `clusterFrameComponents` `Component`
nothing. In v1 these accepted any component, so one that required more, such as
the extension instance, compiled and got `undefined` for it; in v2 it does not
compile. Pass what the component needs from the registration instead:
`Page: () => <MyPage extension={this} />`.

A `kubeObjectDetailItems` `Details` or a `kubeObjectMenuItems` `MenuItem` may
be typed for the resource it is registered for, such as
`Renderer.Component.KubeObjectDetailsProps<Renderer.K8sApi.Pod>` or the props
of your own `Renderer.K8sApi.LensExtensionKubeObject` subclass. Register it with
`Renderer.K8sApi.detailsFor` or `Renderer.K8sApi.menuItemFor`, which take the
model class instead of `kind` and `apiVersions`:

```tsx
import { Renderer } from "@freelensapp/extensions";

export default class MyExtension extends Renderer.LensExtension {
  kubeObjectDetailItems = [Renderer.K8sApi.detailsFor(Gateway, { priority: 10, Details: GatewayDetails })];

  kubeObjectMenuItems = [Renderer.K8sApi.menuItemFor(Gateway, { MenuItem: GatewayMenuItem })];
}
```

The helpers return the plain registrations, with `kind` from the class's static
`kind` and `apiVersions` from its `crd.apiVersions` or, for a built-in class,
its `apiBase`. They type the component's `object` as an instance of the class,
so a component written for another kind does not compile. A plain registration,
with `kind`, `apiVersions` and `components` written out, still works, but
nothing ties its component to its `kind`: one registered under the wrong `kind`
compiles and gets an object whose `spec` and `status` are not the ones it reads.

Pass `apiVersions` to the helper when the cluster may serve the resource under
a version the class does not name, as it does for `HorizontalPodAutoscaler`,
`Ingress` and `IngressClass`; an object read under another version does not
match the registration. A class without a `kind`, or without any source of
`apiVersions`, makes the helper throw, and your extension fails to load with
that error.

The check compares the models' shapes, and declared `spec` and `status` types
do not make two models different enough for it: specs that differ only in
optional fields, as those of two versions of one kind usually do, are each
assignable to the other, and a component written for one version compiles
against the class of the other. Declare the instance `kind` and `apiVersion` of
your model class as literal types, matching its static `kind` and
`crd.apiVersions`, with a union of literals for a class that serves several
versions:

```ts
export class Example extends Renderer.K8sApi.LensExtensionKubeObject<
  Renderer.K8sApi.NamespaceScopedMetadata,
  ExampleStatus,
  ExampleSpec
> {
  declare kind: "Example";
  declare apiVersion: "example.freelens.app/v1alpha1";

  static readonly kind = "Example";
  static readonly crd = {
    apiVersions: ["example.freelens.app/v1alpha1"],
    plural: "examples",
    singular: "example",
  };
  // …
}
```

Then a component written for another version, or another kind, does not
compile against the class. `declare` emits nothing, so the class behaves at
runtime as before; keep it, because under standard class-field semantics a
field written without it (`kind!: "Example"`) resets the value the base class
assigned. See
[C6](./api.md#c6-registration-and-the-extension-instance) for the details.

`customResources` is new in v2. List in it the model classes of the custom
resources your extension presents with a sidebar entry and pages of its own:

```ts
export default class MyExtension extends Renderer.LensExtension {
  customResources = [Kustomization, HelmRelease];
}
```

The host reads the group and plural of each from its `crd.apiVersions` and
`crd.plural`, or, for a class without a `crd`, from its `apiBase`, and while
your extension is enabled it leaves those resources out of the **Custom
Resources** tree of the cluster sidebar, where they would otherwise be listed a
second time under their API group. Their definitions stay in the
**Definitions** list, and the host's own list and details stay reachable by URL
and from the command palette. Leave out a model you only decorate with detail
or menu items and give no page of its own: registered, it would leave the tree
with nothing in its place. The classes of two versions of one resource name the
same group and plural, so listing both is harmless. A class without a `kind`,
without a `crd` or `apiBase` the group and plural can be read from, or naming a
resource of the core group, is rejected with an error in the log naming it, and
its resource stays in the tree.

`customResourceColumns` is new in v2 too. An extension whose details panel shows
what the printer columns of its custom resource already show, in another
format, renders those columns with its own component or hides them, with
`Renderer.K8sApi.columnsFor`:

```tsx
customResourceColumns = [
  Renderer.K8sApi.columnsFor(Kustomization, {
    columns: {
      Ready: { Render: ({ object }) => <ReadyBadge object={object} /> },
      Status: { hidden: true },
    },
  }),
];
```

The key is the `name` of the printer column as the definition writes it. See
[C6](./api.md#c6-registration-and-the-extension-instance) for how the host
matches, renders and rejects the entries.

A page that typed its parameters by name, such as
`PageComponentProps<{ query: string }>` or `{ params?: { query: PageParam } }`,
no longer fits `Page`, because the host knows the names only at runtime, from
the registration. Take `Common.Types.PageComponentProps` instead and read
`params.<name>`, a `Renderer.Navigation.PageParam` whose `get()` returns the
current value; a name the registration's `params` does not declare is
`undefined`:

```tsx
const MyPage = ({ params }: Common.Types.PageComponentProps) => <p>{params.query.get()}</p>;
```

Two members are worth knowing before you need them:

- **`this.manifestPath`** is how you locate your own shipped files. In the
  renderer it is the only route — there is no `__dirname` under URL-based
  loading.
- **`await this.getExtensionFileFolder()`** gives you a writable directory of
  your own. It is keyed by `storeName` through a hash, so it survives reinstalls
  and version changes — unlike your install directory, which deliberately does
  not.

## HTTP: `Main.Util.fetch` and the renderer's `fetch`

In v2 the host provides the HTTP client of the main process, and in the
renderer the global `fetch` is the client:

| Process  | Client             | What answers the call                                                                       |
| -------- | ------------------ | ------------------------------------------------------------------------------------------- |
| main     | `Main.Util.fetch`  | the same client the app uses for its own binary and JSON downloads and its metrics requests |
| renderer | the global `fetch` | Chromium's `fetch`, with the window session's settings                                      |

`Main.Util.fetch` is an addition to `Common.Util` — `Main.Util` carries
everything `Common.Util` does, plus `fetch`. It is typed as the standard
`fetch`, the one `@types/node` declares, so it takes what Node's global `fetch`
takes, a `Request` included, and answers with a `Response`. `Renderer.Util` has
no `fetch`: the global is already the client the host uses in the renderer.

**In main, prefer `Main.Util.fetch` over `globalThis.fetch`.** The global exists
there, but it knows nothing about the user's `httpsProxy` preference, their
`caCertificates` / `allowUntrustedCAs` settings, or the Freelens proxy. The
host-provided client honours all three, so an extension that uses it works in
the corporate-proxy and custom-CA setups where the global would simply fail —
without the extension having to implement any of it. Neither client is the way
to a catalog cluster's API server; see
[Reaching a catalog cluster](#reaching-a-catalog-cluster).

**In the renderer, use the global `fetch`.** It is Chromium's, and needs none of
that: requests to the cluster go to the frame's own origin, whose certificate
the window's session already trusts. The renderer session takes the _system_
proxy, while only main honours the `httpsProxy` preference, so a request that
has to follow that preference belongs in main, reached over `Renderer.Ipc` /
`Main.Ipc`.

**For a bundled library in main, pass `Main.Util.fetch`.** A library that takes
a `fetch` option — the OpenAI SDK under `@langchain/openai`, the HTTP transports
of the MCP SDK — types it with the standard `fetch`, which `Main.Util.fetch` is,
so it fits with no assertion. Do not bundle a client of your own for it, and do
not leave the library on its default `fetch` in main: either would ignore the
user's proxy and CA settings, the reason C12 asks for the host's client.

```ts
import { Main } from "@freelensapp/extensions";
import { ChatOpenAI } from "@langchain/openai";

const model = new ChatOpenAI({
  apiKey,
  configuration: { fetch: Main.Util.fetch },
});
```

A `Request` the library builds is passed on as its URL and an init made of its
method, headers, body, signal and `redirect`; an init given with it applies on
top. `dispatcher` is dropped from the init, because the host's client sends
every request through the dispatcher that applies the user's proxy and CA
settings. The response is undici's `Response`, so `instanceof Response` is not
a reliable check on it (see [C12](./api.md#c12-http)). If you wrote an adapter
of your own around `Main.Util.fetch` for this, it can go. In the renderer a
library's default `fetch` is the global one, which is the right client there.

### The request and response types are structural

`FetchRequestInit` and `FetchResponse` — the types that reach you through
`K8sApi.KubeJsonApi` and `KubeApi.list()`'s `reqInit` — describe HTTP
structurally rather than by naming a runtime's classes:

```ts
interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  readonly headers: { get(name: string): string | null };
  readonly body: ReadableStream<Uint8Array> | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}
```

This is what the two processes actually have in common. The host's HTTP in the
renderer really returns Chromium's `Response` and in main really returns
undici's — structurally compatible classes, but distinct ones — so a contract
that named either would be describing one process and quietly misdescribing the
other. It also means `res instanceof Response` is not a reliable check in main;
test `res.ok` or `res.status` instead.

`Main.Util.fetch` is not one of these types: it is the standard `fetch`, and
its response a `Response`.

Two consequences for your code:

- **A `FetchResponse` is not a `Response`.** Passing it where a
  `FetchResponse` is expected is fine, and reading the members above is fine.
  Assigning it to a variable annotated `Response` is not, because
  `FetchResponse` is the wider type. `blob()`, `formData()`, `clone()`, `url`,
  `redirected` and `type` are not part of the contract; if you need one, make
  that request with `Main.Util.fetch` in main or the global `fetch` in the
  renderer.
- **The fetch types add no `lib.dom` requirement.** They name only
  `AbortSignal`, `ReadableStream`, `URL` and `Uint8Array`, all of which
  `@types/node` declares as well, and `Main.Util.fetch` is typed as the global
  `fetch` both declare. (The published surface as a whole still needs the DOM lib — its
  React component types do — see
  [`tsconfig.json` for an extension](#tsconfigjson-for-an-extension).)

Request bodies in `reqInit` are
`string | Uint8Array | ArrayBuffer | ReadableStream<Uint8Array>`. `Blob`,
`FormData` and `URLSearchParams` are not accepted there; encode to a string
(`params.toString()`, `JSON.stringify(...)`) or a `Uint8Array` first.
`Main.Util.fetch` takes every body the standard `fetch` takes.

### `dispatcher` is gone from `reqInit`

`FetchRequestInit` used to carry an undici `dispatcher`. It required an
extension to depend on `undici` in order to fill a slot it had no way to make
use of, so the slot is gone and `undici` is no longer among the type
dependencies `@freelensapp/extensions` declares. The capability it gestured at —
HTTP that respects the user's proxy and CA settings — is `Main.Util.fetch`,
which sends every request through the host's dispatcher and drops one given in
its init.

### Reaching a catalog cluster

`Main.Util.fetch` is for HTTP outside the cluster. It cannot talk to a cluster's
API server on its own: it carries no client certificate or cluster CA from a
kubeconfig, it runs no `exec` credential plugin
(`gke-gcloud-auth-plugin`, `aws`, `kubelogin`) and refreshes no OIDC token, and
the proxy it applies is the app-wide `httpsProxy` preference, while a cluster
has a proxy setting of its own.

A v1 extension that talked to a catalog cluster from main usually built its own
client from the cluster entity's `kubeConfigPath`: `@kubernetes/client-node`
loaded from the file, or a `fetch` to the server address with the kubeconfig's
TLS settings. Such a client still works in v2 on a plain network, so nothing
points at it, but it goes around the Freelens proxy: it ignores the cluster's
proxy setting and everything else Freelens does for the cluster.

Reach a catalog cluster through the host instead, in main as in the renderer:

- `K8sApi.forCluster(cluster, Kind)` gives a `KubeApi` of one kind, as in v1;
- `K8sApi.KubeJsonApi.forCluster(clusterId)` gives a client that takes the path
  of any request to the API server.

Both send the request through the Freelens proxy to the cluster's own proxy,
which authenticates with the cluster's kubeconfig, credential plugins included,
and applies the cluster's proxy setting. A `kubectl` or `helm` you spawn needs
the same: run it with the environment of `Main.Shell.getEnvironment(clusterId)`
rather than with the raw kubeconfig (see C15 in
[`api.md`](./api.md#c15-the-hosts-kubectl-helm-and-terminal-environment)).

In main, by path:

```ts
import { Main } from "@freelensapp/extensions";

type KubeJsonApiData = Main.K8sApi.KubeJsonApiData;
type KubeJsonApiDataList = Main.K8sApi.KubeJsonApiDataList;

const api = Main.K8sApi.KubeJsonApi.forCluster(clusterId);

// The path starts at the API server's root, with `/api` or `/apis`
const pods = await api.get<KubeJsonApiDataList>("/api/v1/namespaces/default/pods", {
  query: { labelSelector: "app=web" },
});

// `data` is sent as the JSON body
await api.post("/api/v1/namespaces/default/configmaps", {
  data: {
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: { name: "example" },
    data: { key: "value" },
  },
});

// A patch type goes in the `content-type` header, in lowercase
await api.patch(
  "/api/v1/namespaces/default/configmaps/example",
  { data: { data: { key: "other" } } },
  { headers: { "content-type": "application/merge-patch+json" } },
);

// A subresource continues the path past the object's name
const scale = await api.get<KubeJsonApiData>("/apis/apps/v1/namespaces/default/deployments/web/scale");

await api.patch(
  "/apis/apps/v1/namespaces/default/deployments/web/scale",
  { data: { spec: { replicas: 3 } } },
  { headers: { "content-type": "application/merge-patch+json" } },
);

await api.del("/api/v1/namespaces/default/configmaps/example");
```

The patch types are `application/json-patch+json`,
`application/merge-patch+json` and `application/strategic-merge-patch+json`,
and `application/apply-patch+yaml` for server-side apply, which the API server
also refuses without a `fieldManager` query parameter
(`{ data, query: { fieldManager: "my-extension" } }`). Without the header the
request goes out as `application/json`, which the API server refuses for a
patch.

**Header names in `reqInit` must be lowercase.** `reqInit` is merged into the
client's default headers, `{ "content-type": "application/json" }`, key by key
and case-sensitively. A patch type given as `Content-Type` does not replace
the default: the request carries both keys, and the API server does not get
the patch type alone. Only `content-type` replaces it, which is the spelling the
host itself uses for its patch requests.

**What a request resolves with.** The body is read by the `content-type` of
the response. A JSON type (`application/json`, or one with a `+json` suffix)
is parsed. Any other type, such as the `text/plain` of pod logs, gives the text
as it is, even when it looks like JSON. A response without a `content-type` is
parsed when its body parses and gives the text otherwise. An empty body gives
`{}`.

**What a failed request rejects with.** A request that is answered with a
status outside 2xx rejects, with one of two shapes, neither of them an `Error`:

- A GET answered 403 rejects with the response body itself: the Kubernetes
  `Status` object (`{ kind: "Status", message, reason, code, … }`), or the
  text of a body that is not JSON.
- Every other failure rejects with a `JsonApiErrorParsed`. It has no
  `message`, and its `toString()` gives the messages parsed from the response,
  one per line: the `message` of a `Status`, or the text of the body. Its
  `status` is the HTTP status of the response, and its `code` is the `code` of
  the `Status` in the body, or that HTTP status when the body has no numeric
  `code`, such as the text of the error page of a proxy or an empty body. The
  class is not part of the API, so test for it by its shape, not with
  `instanceof`.

A response with a JSON `content-type` whose body does not parse rejects with a
`JsonApiErrorParsed` whatever its status, 2xx included. Its `toString()` gives
the status and the length of the body. For a status outside 2xx it also quotes
the first 200 characters of the body, such as the error page of a proxy; a 2xx
body is never quoted.

A response that the cluster cuts off after its status does not resolve with
part of its body: the request rejects with the `Error` of reading the body,
whatever its `content-type`.

A response body is read up to 256 MiB. A larger one, by its `content-length`
or by the bytes received, is not read to the end: the transfer stops and the
request rejects with a `JsonApiErrorParsed`, whatever its status and
`content-type`. Its `toString()` gives the status and the limit. A request
that may answer with more, such as a list of every object of a kind in a large
cluster, should narrow it with a namespace, a label or field selector, or
`limit` and `continue`.

A request that gets no answer at all rejects with the `Error` of the
underlying `fetch`, and an aborted request with the `DOMException` of the
abort. Neither has a status code.

**The status code of a failed request.** `K8sApi.getStatusCode(error)`, in
`Main` and in `Renderer`, gives the status code of every shape above: the
`code` of a `JsonApiErrorParsed`, and the `code` of the `Status` a GET answered
403 rejects with. It follows the `cause` of an `Error`, so it also reads the
`Error` a `KubeObjectStore` reports a failed load with, whose `cause` is the
rejection of the request. It gives `undefined` for everything without a
status code: the text of a 403 that is not a `Status`, the error of a request
that got no answer, and an aborted request. Decide by the code, not by the text
of the error:

```ts
type Failure = "forbidden" | "not-served" | "failed";

function classifyFailure(error: unknown): Failure {
  switch (Renderer.K8sApi.getStatusCode(error)) {
    case 401:
    case 403:
      return "forbidden";
    case 404:
      // On a list of a custom resource: its CRD is not installed
      return "not-served";
    default:
      return "failed";
  }
}
```

The usual `error instanceof Error ? error.message : String(error)` shows
`[object Object]` for a 403. A formatter that handles all three shapes, with
the status code when there is one:

```ts
function describeError(error: unknown): string {
  const code = Renderer.K8sApi.getStatusCode(error);
  const message = describeMessage(error);

  return code === undefined ? message : `${code}: ${message}`;
}

function describeMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  if (typeof error === "object" && error !== null) {
    // A `Status` object, the body of a GET answered 403
    if ("message" in error && typeof error.message === "string") {
      return error.message;
    }

    // A `JsonApiErrorParsed`, whose `toString()` gives the parsed messages
    const text = String(error);

    if (text && text !== "[object Object]") {
      return text;
    }
  }

  return JSON.stringify(error);
}
```

The methods of a `KubeApi` from `K8sApi.forCluster` make their requests through
the same client and reject with the same shapes, or with an `Error` of their
own: when API discovery finds no version of the resource the cluster serves,
or when a response is a list where one object was expected, or the other way
round.

**A cluster that is not connected.** The Freelens proxy does not look at the
cluster's state. For a cluster in the catalog it starts the cluster's own proxy
on demand and the request is answered, with the kubeconfig's authentication run
for it, while the cluster stays disconnected in the UI. If that proxy cannot
start, the request is answered 503 with a Kubernetes `Status` whose `reason` is
`ServiceUnavailable`, so the call rejects with a `JsonApiErrorParsed` as above.
The other ways to reach a cluster from main refuse instead: `Main.K8s` answers
a cluster that is not connected with a 503 `ClusterNotAccessible` result, and
its functions reject with that result's message, while the functions of
`Main.Shell` reject with "The cluster … is not connected".

When your extension should not connect a cluster the user left disconnected,
check its state before the request:

```ts
import { Common, Main } from "@freelensapp/extensions";

const cluster = Main.Catalog.getClusterById(clusterId);

if (cluster?.status !== Common.Clusters.ClusterConnectionStatus.CONNECTED) {
  throw new Error(`The cluster ${cluster?.name ?? clusterId} is not connected`);
}
```

The same state is the `status.phase` of the cluster's catalog entity. To follow
it as it changes, run a mobx `reaction` on the call: `getClusterById()` and
`getAllClusters()` are observable through the host's mobx, in both processes
([C5](./api.md#cataloggetallclusters-and-getclusterbyid-are-observable)).

## `K8sApi.forRemoteCluster` removed

`Main.K8sApi.forRemoteCluster` / `Renderer.K8sApi.forRemoteCluster` and the
`IRemoteKubeApiConfig` type are gone in v2. The function built a
`KubeApi` pointing straight at an arbitrary API server URL, bypassing both the
catalog and the proxy, and configured TLS itself from `caData`,
`skipTLSVerify`, `clientCertificateData` / `clientKeyData` or a custom
`https.Agent`.

It was inherited from Lens, undocumented since it was introduced, and has no
known consumers — no in-tree callers, and no hits across the Freelens
extensions that could be surveyed. Once the host stops owning the TLS setup,
it also cannot be implemented honestly in the renderer: the renderer's `fetch`
is Chromium's and has no hook for a custom TLS configuration, so those options
would be silently ignored rather than applied.

`forCluster` is unaffected — it addresses a **catalog** cluster through the
proxy, which keeps handling authentication (see
[Reaching a catalog cluster](#reaching-a-catalog-cluster)).

If your extension needs to reach a cluster that is not in the catalog, talk to
its API server directly — the `KubeApi` machinery does not buy you anything
there once it no longer owns the TLS setup.

From the main process, use [`Main.Util.fetch`](#http-mainutilfetch-and-the-renderers-fetch)
rather than bundling an HTTP client: it already honours the user's `httpsProxy`
preference and their `caCertificates` / `allowUntrustedCAs` settings, which is
most of what a remote API server needs and all of what a corporate network
needs. Bundle your own client only for the part it genuinely cannot express —
per-request client certificates, or a CA that is trusted for this one call and
nothing else — and prefer doing that work in main, where a TLS configuration
can be applied at all.

## `Renderer.K8sApi` concrete store classes removed

The host's built-in store **classes** are no longer exported from
`Renderer.K8sApi` — `PodStore`, `DeploymentStore`, `CronJobStore`,
`CustomResourceDefinitionStore` and the rest, together with their v1 aliases
(`PodsStore`, `CRDStore`, `HPAStore`, …).

They were never designed as API. Most of them take a host dependency bag as the
first constructor argument — `CronJobStore`'s is
`KubeObjectStoreDependencies & { getJobsByOwner: GetJobsByOwner }` — which an
extension can neither build nor name, so the classes could not be instantiated
from outside the host in the first place. Exporting them anyway would freeze
those bags as public API under
[C14](./api.md#c14-versioning-and-compatibility), which means
refactoring an internal store dependency would formally become a breaking change
to the extension API. v2.0.0 is where that goes away.

**What stays, unchanged:**

- the store **singletons** — `podsStore`, `deploymentStore`, `cronJobStore`,
  `crdStore`, `eventStore`, `namespaceStore` and the rest of the list. These are
  the instances the host itself uses, they keep their full inferred type, and
  they are what the published extensions actually read;
- the generic base class `Renderer.K8sApi.KubeObjectStore<T>` (and
  `Main.K8sApi.KubeObjectStore<T>`), whose extension-facing constructor is
  `(api, opts)` — the host injects the dependencies for you;
- the static `getStore()` of `LensExtensionKubeObject`, called on your own
  class (`MyKind.getStore<MyKind>()`), and `apiManager.getStore()`, for
  reaching a store by its API.

So there are three replacements, depending on what you were doing:

```diff
-const pods: Renderer.K8sApi.PodStore = Renderer.K8sApi.podsStore;
+const pods = Renderer.K8sApi.podsStore;

-function summarize(store: Renderer.K8sApi.DeploymentStore) { … }
+function summarize(store: typeof Renderer.K8sApi.deploymentStore) { … }

-class MyStore extends Renderer.K8sApi.PodStore { … }
+class MyStore extends Renderer.K8sApi.KubeObjectStore<MyResource, MyApi> { … }
```

An instance keeps its full inferred type, so `typeof` is a complete replacement
for the class in a type position — it is the type of the host's store, not a
widened one.

Two of the removed classes have no exported singleton: `IngressClassStore` and
`CustomResourceStore` (alias `CRDResourceStore`). No API object for either is
exported, so reach their stores through `apiManager.getStore()` with the API
base path:

```ts
const ingressClasses = Renderer.K8sApi.apiManager.getStore("/apis/networking.k8s.io/v1/ingressclasses");
```

For a custom resource, pass that resource's base path
(`/apis/<group>/<version>/<plural>`), or call the static `getStore()` on your
own `LensExtensionKubeObject` subclass. The host registers an API, and with it a
store, for every version of a CRD that the cluster serves, so `getApi()` and
`getStore()` resolve to the first entry of your class's `crd.apiVersions` that
the cluster serves; list the version you prefer first. When the CRD is deleted,
the host removes the APIs and stores it created for it: `getApi()` and
`getStore()` fail again for them, and the watches of those stores stop. An API
or a store your extension registered itself, with `apiManager.registerApi()` or
`registerStore()`, is not among them: it stays registered, keeps resolving and
keeps watching, and stopping it is up to your extension.

That advice assumes one class that lists every version. A v1 extension often
has one class per version instead, each with a single `apiVersions` entry, such
as `MyKind_v1` and `MyKind_v1beta1`. The v1 host registered an API only for the
preferred version of a CRD, so only one of those classes resolved. In v2 every
class whose version the cluster serves resolves, and code that walks the
classes sees the same objects once per served version: loaded and watched
twice, and rendered twice under the same React key. The type check does not
show it. Either list every version in one class, or pick one class yourself,
for example the first whose `getStore()` succeeds:

```ts
// In preference order. Call it while rendering an `observer`: the host registers
// the APIs after the cluster frame has loaded the CRDs, and `getStore()` reads
// the observable registry, so the component renders again when they arrive.
const findServedMyKind = () =>
  [MyKind_v1, MyKind_v1beta1].find((kind) => {
    try {
      kind.getStore();
      return true;
    } catch {
      return false;
    }
  });
```

The same holds for any code that calls `getStore()` or `getApi()` to decide
what to render. A page can render before the CRDs have loaded — the host
restores the last page when a cluster is opened — and a component that is not
an `observer` keeps the result of its first render, typically that the kind is
not installed.

If you were subclassing a built-in store, extend `KubeObjectStore` over your own
`KubeApi` instead, and register it with `apiManager`. If you find a case none of
the three replacements covers, open an issue: adding a symbol back to the API is
cheap, removing one is not, so this can return in a 2.x release.

### Loading and watching a host store

`KubeWatchApi.subscribeStores` is an internal host dependency and is not part of
the extension API. An extension that reads a host store should drive the store
through its public loading and subscription methods instead:

```ts
const onLoadFailure = (error: Error) => {
  console.error("Failed to load Kubernetes objects", error);
};

// `loadAll()` performs a list request even when `isLoaded` is already true.
// Call it when your view mounts or when the namespace selection changes.
await podsStore.loadAll({ onLoadFailure });

// If your extension also owns a watch, pass the same failure handler here.
const unsubscribe = podsStore.subscribe({ onLoadFailure });
// Later, when the view unmounts:
unsubscribe();
```

Use `reloadAll({ force: true })` instead if you specifically want the
already-loaded guard; plain `reloadAll()` returns without loading when
`isLoaded` is true. `loadAll()` defaults to the current namespace selection and
accepts an explicit `namespaces` array when your view uses a different scope.

The store keeps `isLoaded` true after its first successful load, and the host
does not reload every store for every extension mount. Do not infer the loaded
namespace set from `isLoaded`; request the namespaces your view needs.

For the namespace filter, use `namespaceStore.onContextChange()` to follow
selection changes. The `contextNamespaces`, `selectedNames`, and
`allowedNamespaces` properties on `namespaceStore` are deprecated because they
do not include every source of cluster or context namespace configuration.
Pass the namespaces supplied by the reaction to `loadAll()`:

```ts
const unsubscribeFromNamespaces = namespaceStore.onContextChange(
  (namespaces) => {
    void podsStore.loadAll({ namespaces, onLoadFailure });
  },
  { fireImmediately: true },
);
```

Keep the disposer returned by `onContextChange` and the one returned by
`subscribe()`, and call them when your extension view stops using the store.

### `NamespaceSelectBadgeNonInjected` is gone with them

`Renderer.Component` used to re-export the whole
`namespace-select-badge` module, which put the uninjected component
`NamespaceSelectBadgeNonInjected` and its `Dependencies` bag on the surface by
accident. Both are gone; `NamespaceSelectBadge` and `NamespaceSelectBadgeProps`
are exported explicitly and unchanged. Render the injected component — it
resolves the namespace filter from the host container itself:

```tsx
<Renderer.Component.NamespaceSelectBadge namespace={object.getNs()} />;
```

## `Util` members that need Node removed

`Common.Util` carries every export of the host's utilities package except the
ones that need Node or Electron in the renderer, which v2 does not guarantee
there ([C5](./api.md#util-is-freelensapputilities-minus-the-node-bound-members)).
These are gone from `Common.Util`, and with it from `Main.Util` and
`Renderer.Util`. No extension is known to use them; if you need one back in a
form that works without Node, ask for it.

- **`base64`** — use `TextEncoder` / `TextDecoder` with `btoa` / `atob`:
  `btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(""))`
  to encode, and
  `new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))`
  to decode, which throws on input that is not UTF-8 as `base64.decode` did.
- **`readFileFromTar`**, **`listTarEntries`** — read the archive in your main
  entry, with `tar` bundled or with Node directly, and hand the result to the
  renderer over `Main.Ipc` / `Renderer.Ipc`.
- **`unionPATHs`** — a `PATH` belongs to the processes main spawns; build it in
  main, splitting and joining on `path.delimiter`.
- **`isBuffer`** — there is no `Buffer` in the renderer to test for; test for
  `Uint8Array`, which `Buffer` extends.
- **`isErrnoException`**, **`isExecException`**, **`isExecFileException`**,
  **`isChildProcessError`**, **`isRequestError`** — these narrow errors thrown
  by Node's `fs`, `child_process` and `http`, which only main can call. Do that
  work in main, test the error there (`error instanceof Error && "code" in error`
  covers most uses), and send the renderer the outcome over `Ipc`.
- **`openExternal`**, **`openBrowser`** — in the renderer, call
  `window.open(url)` or render an `<a href={url} target="_blank">`. The host's
  window-open handler refuses every new window and hands an `http:` or `https:`
  URL to the system browser instead, which is what these did; any other scheme
  is dropped. In main, call Electron's `shell.openExternal(url)`.

## Unused members removed

These members are gone from v2. No extension is known to use them, and keeping
them meant publishing `react-window` or Electron's own types as part of the API,
the latter in `Common`, which renderer code reads too.

- **`Renderer.Component.RowProps`** — the props of a row of `VirtualList` were
  `react-window`'s. `getRow` returns the element of a row, as before, and its
  `style` gets the position of the row.
- **`appMenus` and `trayMenus`** on `LensMainExtension`, with
  `Common.Types.MenuRegistration` and `Common.Types.TrayMenuRegistration` — no
  replacement. The application menu and the tray belong to the host.
- **`Common.Types.IpcRendererEvent`** — the event a `Renderer.Ipc` listener
  receives is typed `unknown`; leave that first parameter alone.
- **`Common.Types.IpcMainEvent`** and **`Common.Types.IpcMainInvokeEvent`** —
  `Main.Ipc.listen` and `Main.Ipc.handle` still type their handler's event, so
  an inline handler needs no annotation. Where you name the type yourself,
  import it from `electron` (`import type { IpcMainEvent } from "electron"`) in
  your main code.

**`Renderer.Component.VirtualList`** stays, with `VirtualListProps` and
`VirtualListRef`, but none of its types is `react-window`'s any more:

- `VirtualListRef.scrollToItem` takes a `VirtualListAlign`, which has the
  values of `react-window`'s `Align`. Replace an import of `Align` from
  `react-window` with it.
- `onScroll` gets the scroll event of the element that scrolls, not
  `react-window`'s `ListOnScrollProps`. Read the offset from
  `event.currentTarget.scrollTop`.

## Node and Electron in the renderer

**Renderer code gets no Node and no Electron in v2**, `require()` included
([C4](./api.md#c4-module-format-and-loading)). They are still
reachable, because the renderer is not context-isolated yet, but nothing
guarantees them and they may disappear in any release. Everything that used to
lean on them in the renderer has a replacement already:

- the renderer entry point is ESM, loaded by URL, not `require()`d from disk;
- the host APIs and the shared libraries come from
  `globalThis.FreelensExtensionApi`, not from `require()`;
- your dependencies are bundled, and there is no `node_modules` next to a
  renderer entry point to resolve anything from;
- HTTP is the global `fetch`, Chromium's (see
  [HTTP](#http-mainutilfetch-and-the-renderers-fetch));
- running programs belongs to main.

**The general rule: do Node work in your main entry point and talk to it over
`Main.Ipc` / `Renderer.Ipc`.** Main keeps Node and Electron, and a handler there
can return anything that survives structured cloning:

```ts
// main.ts
import { Main } from "@freelensapp/extensions";
import { X509Certificate } from "node:crypto";

class CertificateIpc extends Main.Ipc {}

export default class MyExtension extends Main.LensExtension {
  onActivate() {
    CertificateIpc.createInstance(this).handle("describe-certificate", (_event, pem: string) => {
      const certificate = new X509Certificate(pem);

      return { subject: certificate.subject, validTo: certificate.validTo };
    });
  }
}
```

```ts
// renderer.tsx
import { Renderer } from "@freelensapp/extensions";

class CertificateIpc extends Renderer.Ipc {}

export default class MyExtension extends Renderer.LensExtension {
  onActivate() {
    CertificateIpc.createInstance(this);
  }
}

export function describeCertificate(pem: string): Promise<{ subject: string; validTo: string }> {
  return CertificateIpc.getInstance().invoke("describe-certificate", pem);
}
```

What to use instead of each Node or Electron module v1 extensions called from
the renderer:

| v1                                                                                                                     | Replacement                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `node:crypto` hashing                                                                                                  | `Util.sha256Hex` (synchronous SHA-256), `Util.createReactKey` for a React `key`, or Web Crypto `crypto.subtle.digest` where asynchronous is fine |
| `node:crypto` `randomUUID()` / `randomBytes(n)`                                                                        | `globalThis.crypto.randomUUID()` / `globalThis.crypto.getRandomValues(new Uint8Array(n))`, with no import                                        |
| `crypto.X509Certificate`                                                                                               | `Renderer.Component.SecretCertificates` to show the certificates of a secret; otherwise main plus `Ipc`, as there is no web equivalent           |
| `http` / `https`                                                                                                       | `fetch`                                                                                                                                          |
| `electron` `ipcRenderer`                                                                                               | `Renderer.Ipc`                                                                                                                                   |
| `electron` `clipboard`                                                                                                 | `navigator.clipboard.writeText()` / `readText()`, which return Promises; Electron 44 removes `clipboard` from the renderer                       |
| `ipcRenderer` on a host channel, to open your preferences (`"ipc:broadcast-main"` with `"renderer:navigate"`, for one) | `navigateToPreferences()` on your `LensRendererExtension` instance                                                                               |
| `os` platform checks                                                                                                   | `Common.App.isMac` / `isWindows` / `isLinux`                                                                                                     |
| `process.env`                                                                                                          | read it in main and pass it over `Ipc`                                                                                                           |
| `Buffer`                                                                                                               | `Uint8Array`, `TextEncoder` / `TextDecoder`                                                                                                      |
| `AsyncLocalStorage`                                                                                                    | no browser equivalent; pass the context explicitly                                                                                               |

`Renderer.Ipc.listen` still calls your listener with an event object before the
broadcast's arguments, but that first parameter is typed `unknown` now: only
the arguments after it are guaranteed, so a `(_event, ...args) => …` listener
keeps compiling and one that reads `event.sender` stops. `Main.Ipc` is
unchanged, since main has Electron.

`Renderer.Ipc` reaches your own main entry and nothing of the host's: the
host prefixes every channel it names with one derived from your extension's
id. A v1 extension that sent on
one of the host's own channels to open its preferences, from a cluster frame
in particular, calls `navigateToPreferences()` on its `LensRendererExtension`
instance instead. It opens this extension's preferences tab from any frame (see
[Routing](#routing-react-router-re-exports-removed)).

A SHA-256 in the renderer, for example, becomes a call to `Util.sha256Hex`,
which every one of `Common.Util`, `Main.Util` and `Renderer.Util` carries. It
is synchronous, so it works where a value has to exist during render, and it
returns the same lowercase hex digest as `node:crypto`, a string being hashed
as UTF-8 in both:

```ts
import { Renderer } from "@freelensapp/extensions";

// Was: crypto.createHash("sha256").update(text).digest("hex")
const hex = Renderer.Util.sha256Hex(text);
```

For a React `key` or a cache key, use `Util.createReactKey(data)` instead. It
returns 16 lowercase hex characters from a fast, non-cryptographic hash of
`JSON.stringify(data)`, so the key order of an object changes the result, and
it throws a `TypeError` for a value `JSON.stringify` does not serialize, such
as `undefined` or a function. Its algorithm is not part of the contract: the
key is stable within a session, so do not persist it or compare it with one
from another version, and use `Util.sha256Hex` where the digest has to be
reproducible. An extension that had its own `createHash` helper for this can
keep its call sites with `import { createReactKey as createHash }`.
`Util.kustomizeHash(resource)` gives the name suffix kustomize appends to a
generated ConfigMap or Secret.

Where asynchronous is fine, Web Crypto does the same without the host:

```ts
const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
```

Random values need no host API at all. The global Web Crypto object exists in
both processes: main has Node's global `crypto`, and every renderer frame is a
secure context, so `randomUUID()` and `getRandomValues()` behave the same in
both:

```ts
// Was: import { randomBytes, randomUUID } from "node:crypto";
const id = globalThis.crypto.randomUUID();
const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
```

Write `globalThis.crypto` rather than a bare `crypto`, and do not import
`crypto` for it. Once a file has `import crypto from "node:crypto"`, a bare
`crypto.randomUUID()` in it means the Node module: it works in main by
accident and breaks the renderer bundle, whereas `globalThis.crypto` always
means Web Crypto. Neither the types nor the bundler need anything: with both
`lib.dom` and `@types/node` in one `tsconfig.json`, the global `crypto` has the
DOM `Crypto` type, and a bundler leaves a global reference as it is.

**In the renderer build, do not mark the Node builtins external.** A v1 bundle
left them as `require("crypto")` calls and Node resolved them at runtime. A v2
renderer bundle is ESM, so an external builtin stays in it as
`import "crypto"`, and a bare specifier like that does not resolve from a
`freelens-extension://` URL: the entry point fails to load, and the extension
with it. Build the renderer entry for the browser and treat every builtin the
bundler still finds as an import to replace from the table above. The **main**
build keeps the builtins external, as before.

**Build the main entry for Node.** A bundled CommonJS package — LangChain, the
MCP SDK and `@kubernetes/client-node` are among them — `require()`s the
builtins, and an ES module has no `require`. What the bundler puts in place of
that call depends on the platform it builds for. Rolldown, and Vite 8 with it,
turns it into a `__require` shim for the `browser` platform, the default of a
Vite build, and the shim throws as soon as Freelens evaluates `dist/main.js`:

```text
Error: Calling `require` for "node:assert" in an environment that doesn't expose the `require` function.
```

For the `node` platform it defines `__require` with
`createRequire(import.meta.url)`, and the bundle loads. So the main run sets
the platform, and the renderer run keeps `browser`:

```js
// vite.config.mjs, the main run
build: {
  rolldownOptions: {
    external: [/^node:/],
    platform: "node",
  },
},
```

The build and the type check pass on either platform, and a test that imports
the bundle through Vitest passes too, because Vitest's module runner gives every
module a `require`. Only evaluating `dist/main.js` in plain Node, or loading the
extension in Freelens, shows the error.

Reaching for `globalThis.require` instead works for now, and is exactly the
dependency that isolating the renderer will break. The host logs a deprecation
warning the first time your renderer code calls it for each module id, naming
your extension and the module, and still returns the module:

```text
[EXTENSIONS]: extension "my-extension" called require("crypto") in the
renderer. Renderer code gets no guarantee of Node or Electron, and require()
may disappear in any release; see "Node and Electron in the renderer" in the
extension migration guide.
```

## Routing: `react-router` re-exports removed

Freelens v2 dropped `react-router` 5, `react-router-dom` 5, and `history` v4
from the host: `react-router` 5 is unmaintained and does not support React 19. Navigation now runs on the
in-house pieces in `@freelensapp/routing`. **This is an intended, extension-
facing breaking change:** the `Common.ReactRouter` / `Renderer.ReactRouterDom`
bundle re-exports no longer exist, so `import { Link } from "react-router-dom"`
via the Freelens bundle will fail to resolve at runtime.

If your extension used them, migrate one of two ways:

- **Preferred — use the host's navigation.** Register pages with
  the declarative `globalPages` / `clusterPages` fields on your
  `LensRendererExtension` subclass — there is no `Renderer.Registrations` — and
  replace react-router `Link` / `Redirect` / `Route` with one of the three ways
  the API navigates:
  - **`navigate(pageId?, params?)` on your `LensRendererExtension` instance**,
    for your own pages. It finds the page by the `id` of its registration, the
    page registered without an `id` when you pass none, and passes `params` as
    the page's parameters, whose keys must be ones the registration's `params`
    declares: another key rejects the promise `navigate` returns. A page
    component gets the instance from its
    registration (`Page: () => <MyPage extension={this} />`, see
    [Registering things](#registering-things-declarative-fields)). A `pageId`
    that matches no registration does nothing, without an error.
  - **`navigateToPreferences()` on your `LensRendererExtension` instance**,
    for your preferences tab, the one that holds the items of your
    `appPreferences`. It works from any frame, a cluster frame included,
    where neither of the other two reaches the preferences. It replaces a v1
    extension's message on one of the host's IPC channels, such as
    `ipcRenderer.invoke("ipc:broadcast-main", "renderer:navigate", …)`, which
    `Renderer.Ipc` cannot send (see
    [Node and Electron in the renderer](#node-and-electron-in-the-renderer)).
  - **`Renderer.Navigation.navigate(location)`** for any other location, given
    as a path string or a `{ pathname, search, hash }` object. **The pathname
    must be absolute.** `navigate` hands it to the browser history unchanged,
    and the browser resolves a relative one against the current URL, so a v1
    call such as `navigate({ pathname: "my-kind" })` reaches the right page only
    from a page at the right depth, and a wrong one from anywhere else, without
    an error. The host logs a warning that names the location, so look for one
    in the DevTools console after the first run. It pushes onto the history of
    the frame it runs in, so from a cluster frame it does not reach the
    preferences, which live in the root frame.

  `navigateToRoute`, which the declaration shows among the `dependencies` of
  `LensRendererExtension`, is not one of them: `dependencies` is the host's
  `protected` injection bag, not API, and it may change in any release (see
  [Dependency injection: bundle your own](#dependency-injection-bundle-your-own)).

  A `<Link>` in your markup becomes **`Renderer.Component.MaybeLink`**, the
  link the host's own details views render. It takes the same `to` as
  `navigate`, a path string or a location object, follows it through the
  host's history on a plain click, and renders its children without a link
  when `to` is empty or missing. For a link to an object's details,
  `Renderer.Navigation` builds the `to`:
  - **`getDetailsUrl(selfLink)`** returns the search string that opens the
    details panel of the object at `selfLink`, on the current page.
  - **`getMaybeDetailsUrl(selfLink?)`** does the same, and returns `""` when
    `selfLink` is empty, so `MaybeLink` renders plain text for an object it
    cannot link to.
  - **`showDetails(selfLink)`** opens the details panel from code, for a click
    handler rather than a link.

  ```diff
  -import { Link } from "react-router-dom";
  +const { MaybeLink } = Renderer.Component;
  +const { getMaybeDetailsUrl } = Renderer.Navigation;

  -<Link to={getDetailsUrl(object.selfLink)}>{object.getName()}</Link>
  +<MaybeLink to={getMaybeDetailsUrl(object.selfLink)}>{object.getName()}</MaybeLink>
  ```

  Route schemas keep the same `react-router` v5 dialect (`/:param?` optionals,
  inline `/:param(regex)` patterns), matched by the in-house `matchPath`, so
  existing path strings are unchanged.
- **Or bundle your own `react-router`, for an extension that renders its own
  router.** The host renders no react-router `<Router>`, so a bundled `Link`,
  `Route` or `useHistory` has no router context in a page or a details panel
  the host renders, and throws when it renders there. This route is only for an extension that
  mounts a `<Router>` of its own around everything that uses it. Add
  `react-router` / `react-router-dom` to your extension's own dependencies and
  bundle them, at a major that supports React 19: react-router 5 does not.

## `Renderer.Component.List` removed

`Renderer.Component.List`, along with its `ListProps` and `SearchFilter` types,
is gone in v2. It was a thin search box plus a `react-table` 7 table,
and its props extended `react-table`'s own `UseTableOptions`, so the package
was part of the published type surface: the column objects an extension passed
in (`Header`, `accessor`, `sortType`, `disableSortBy`, `width`) were
`react-table` column objects.

`react-table` 7 is unmaintained, and its peer range stops at React 18, while
Freelens v2 runs React 19, so the extension API no longer carries it.

If your extension used `List`:

- **Render your own table.** For four columns and client-side sorting this is
  a `<table>`, a `useState` for the sort column, and an `Array.prototype.sort`
  — the host's replacement is about a hundred lines including the stylesheet.
- **Or bundle your own table library.** Add `react-table`,
  `@tanstack/react-table`, or whatever you prefer to your extension's own
  dependencies; the host no longer provides one.

`Renderer.Component.Table` (with `TableHead`, `TableRow`, `TableCell`) is
unaffected and stays. It is the virtualized table the resource views use, it
persists its sort order in the URL, and it expects items with a `getId()` /
`getName()` shape — a different tool than `List` was, but the right one if your
rows are Kubernetes objects.

## `logTabStore.createWorkloadTab` opens a combined logs tab

`Renderer.Component.logTabStore.createWorkloadTab({ workload })` keeps its
signature and changes what it opens. In v1 the tab showed the logs of
the first pod of the workload, with the other pods in a dropdown. In v2 it
shows the logs of all the pods of the workload, merged in chronological order
and tagged with the name of their pod, and it follows the workload: the pods
are read again at every refresh, so a rollout or a scale does not leave the
tab on pods that are gone.

What to check in an extension that calls it:

- The title of the tab is the workload (`Deployment my-app`), no longer its
  first pod.
- The tab reads at most 20 pods of the workload by default, the first ones
  by name. The user sets the number, from 1 to 100, in Preferences >
  Kubernetes > Logs.
- `logTabStore.createPodTab` is unchanged, and is the one to call for the logs
  of a single pod.

## `Renderer.Component.SecretCertificates` shows the certificates of a secret

An extension that shows a secret holding PEM certificates, the secret behind a
`certSecretRef` or a `tls` section for one, renders the same certificate
section as the host's secret details with one component, and needs no parser
or `Ipc` of its own:

```tsx
import { Renderer } from "@freelensapp/extensions";

const { SecretCertificates } = Renderer.Component;

export const MyCertificates = ({ secret }: { secret: Renderer.K8sApi.Secret }) => (
  <SecretCertificates data={secret.data} />
);
```

- `data` is the data of the secret as the API returns it, every value base64
  encoded, as in `Secret.data`. It is the one prop.
- The component finds the `-----BEGIN CERTIFICATE-----` blocks in the values
  and sends only those blocks to the host's main process, which parses them.
  A private key or any other value next to a certificate never leaves the
  renderer.
- For each certificate it shows the subject, the issuer, the DNS names and IP
  addresses, the serial number and the validity, titled with its key, or with
  `key (n/m)` for each certificate of a chain under one key. A block that does
  not parse is left out, and the certificates next to it are still shown.
- It renders nothing while no value holds a certificate that parses, so it can
  be placed unconditionally.
- When `data` changes, it parses the certificates again only if the
  certificate blocks changed, and a response to an older request is ignored.
- It renders under the global class `SecretCertificates`, which a stylesheet
  of the extension may target (see [Styling and CSS](#styling-and-css)).

The props are the contract. The parsed certificate data and the request to
main are internal to the host and are not exported.

## `Common.Credentials` for tokens and passwords

`Common.Store.ExtensionStore` writes its model to a plain JSON file in the user
data directory. A token, a password or an API key kept there is on disk in
clear text: in backups, in a copied profile, readable by other accounts with
access to the disk. Keep such a value in the extension's credentials instead,
which encrypts it with Electron's `safeStorage`:

```ts
import { Common, Renderer } from "@freelensapp/extensions";

export default class MyExtension extends Renderer.LensExtension {
  private readonly credentials = Common.Credentials.forExtension(this);

  async saveToken(token: string) {
    if (!(await this.credentials.isAvailable())) {
      throw new Error("This system has no secret store to keep the token in");
    }

    await this.credentials.set("api-token", token);
  }
}
```

- Pass the extension instance, `this`; the host derives the scope from it.
- The methods are asynchronous in both processes, and every one of them but
  `isAvailable()` rejects when the system has no secret store. There is no
  fallback to clear text, so handle `false` rather than assume the value was
  kept.
- The values are removed when the extension is uninstalled, and kept when it
  is disabled.
- A value already in an `ExtensionStore` stays there until the extension moves
  it: read it from the store, `set` it in the credentials, and remove it from
  the store.

The guarantee, its limits and the failure modes are in
[`Credentials` keeps an extension's values encrypted at rest](./api.md#credentials-keeps-an-extensions-values-encrypted-at-rest).

## Chart.js v4 (`Renderer.Component.BarChart` / `PieChart`)

Freelens bundles Chart.js **v4** (previously v2.9). The `BarChart` and
`PieChart` components re-exported from `Renderer.Component` are thin wrappers
around Chart.js, so their `options` prop is a Chart.js **v4** `ChartOptions`
object. If your extension passes a chart `options` object shaped for the old
v2 API, it must be migrated. The most common changes:

- Scales are keyed objects, not arrays: `scales.xAxes: [{…}]` /
  `scales.yAxes: [{…}]` become `scales.x: {…}` / `scales.y: {…}`.
- Grid/tick styling moved: `gridLines` becomes `grid` (with the axis line
  under `border`), `ticks.fontColor` / `ticks.fontSize` become `ticks.color`
  / `ticks.font.size`.
- Tooltips moved under plugins: `options.tooltips` becomes
  `options.plugins.tooltip`, and the callback signatures now receive a single
  `TooltipItem` context (read `context.parsed.y`, `context.dataset.label`,
  `context.dataIndex`) instead of `(item, data)`.
- Doughnut/pie `cutoutPercentage: 63` becomes `cutout: "63%"`.
- Custom plugins must implement the v4 `Plugin` interface (a required `id`
  and `(chart, args, options)` hook signatures).

See the Chart.js [v3](https://www.chartjs.org/docs/latest/migration/v3-migration.html)
and [v4](https://www.chartjs.org/docs/latest/migration/v4-migration.html)
migration guides for the full list.

## Styling and CSS

In v1 the extension bundler ran a `style-loader`, which injected each imported
stylesheet into the document at runtime. In v2 extensions are built by their
authors in Vite **library mode**, which does the opposite: it _extracts_ CSS to
a sibling asset next to the JS entry and injects nothing. The host loads only
the renderer's JS entry, as an ES module by URL
([C4](./api.md#c4-module-format-and-loading)), so without help that extracted
CSS would never reach the page — which is why early v2 extensions had to import
each stylesheet twice and inline it through a manual `<style>` tag:

```tsx
// The workaround you no longer need:
import styles from "./available-version.module.scss"; // mangled class names
import stylesInline from "./available-version.module.scss?inline"; // raw CSS text
// ...
<style>{stylesInline}</style>;
```

**The host now injects the extension's stylesheet for you.** When the renderer
loads an extension, the extension loader looks next to the renderer entry for a
sibling stylesheet — either `<entry-name>.css` (e.g. `renderer.js` →
`renderer.css`) or a `style.css` in the same folder — and, if present, links it
into the document with a `<link>` at the URL it serves that file from. So you can
import your SCSS the normal way and drop the `?inline` copy and the `<style>`
tag:

```tsx
import styles from "./available-version.module.scss"; // class names only
// no ?inline import, no <style> tag — the host loads the emitted CSS
```

To rely on this, make your Vite library build emit **one** CSS asset next to
the renderer entry:

- Keep Vite's default single-file CSS extraction (it emits `style.css`), or
  name it after the entry. Either is picked up automatically.
- If your build splits CSS per module (for example with
  `output.preserveModules: true`), consolidate it into a single asset, or add a
  runtime CSS-injection plugin such as `vite-plugin-css-injected-by-js` (which
  embeds the CSS into the JS bundle and injects it itself — also fine, since
  extensions run in the host window).

Use **CSS Modules** (`*.module.scss`) to scope an extension's own component
styles; the class names are mangled at build time so they never collide with
the host or with other extensions. For the host's shared component classes
(`.Tooltip`, `.Button`, …), which are global and part of the public API, you
may target them directly — do not redefine them. See
[`docs/styling.md`](../styling.md) for the full styling model.

> Note: the **host's** Tailwind does not reach extensions — its JIT only scans
> core's own source, so a Tailwind class you write expecting the host to have
> emitted it produces no CSS. You are not limited to SCSS/CSS, though: an
> extension can **bring its own Tailwind** by running Tailwind in its own build
> and shipping the generated utilities in its stylesheet. See
> [Bringing your own Tailwind](#bringing-your-own-tailwind).

## Migrating off flexbox.scss

Older extensions relied on the host's in-house **flexbox utility classes**
(`flex`, `column`, `gaps`, `box`, `grow`, `align-center`, …), which the host
used to load globally. **The host no longer ships `flexbox.scss`**, so these
class names now do nothing — an element with `className="flex column"` will no
longer stack vertically, `box grow` will not grow, and so on. This is a
breaking change; extensions must provide the equivalent layout in their own
CSS.

Migrate to **plain CSS** in your own stylesheet: give the element a class and
add the equivalent declarations. Do not depend on any host-generated Tailwind
class — it is emitted only if core happens to use it. (If your extension has
substantial UI and you would rather write utilities inline, you can instead
run your own Tailwind build — see
[Bringing your own Tailwind](#bringing-your-own-tailwind) — but for a handful of
flex rules plain CSS is the lighter option.)

Legacy class → the CSS to add to your own rule:

| Legacy class(es)                                                                       | CSS to add                                                                                                                               |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `flex`                                                                                 | `display: flex`                                                                                                                          |
| `flex inline`                                                                          | `display: inline-flex`                                                                                                                   |
| `flex column` / `column reverse`                                                       | `display: flex; flex-direction: column` / `column-reverse`                                                                               |
| `flex reverse`                                                                         | `display: flex; flex-direction: row-reverse`                                                                                             |
| `flex wrap` / `wrap-reverse`                                                           | `display: flex; flex-wrap: wrap` / `wrap-reverse`                                                                                        |
| `flex fullsize`                                                                        | `width: 100vw; height: 100vh`                                                                                                            |
| `flex auto`                                                                            | `> * { flex: 1 1 0%; }`                                                                                                                  |
| `flex center`                                                                          | `> * { margin: auto; }`                                                                                                                  |
| `justify-flex-start` / `-end` / `justify-space-between` / `-around` / `justify-center` | `justify-content: flex-start` / `flex-end` / `space-between` / `space-around` / `center`                                                 |
| `align-center` / `align-flex-start` / `-end` / `align-stretch` / `align-baseline`      | `align-items: center` / `flex-start` / `flex-end` / `stretch` / `baseline`                                                               |
| `content-*`                                                                            | `align-content: *` (same value names as `align-*`)                                                                                       |
| `gaps`                                                                                 | `gap: 8px` — the host default was `8px` (`--flex-gap`); set the value you actually need. Modern `gap` replaces the old per-child margins |
| `box grow`                                                                             | `flex: 1 0`                                                                                                                              |
| `box grow-fixed`                                                                       | `flex: 1 0 0`                                                                                                                            |
| `box center`                                                                           | `margin: auto`                                                                                                                           |
| `box left` / `box right`                                                               | `margin-right: auto` / `margin-left: auto`                                                                                               |
| `box self-flex-start` / `-end` / `self-stretch` / …                                    | `align-self: flex-start` / `flex-end` / `stretch` / …                                                                                    |
| bare `box`                                                                             | delete it (it was only a marker for the `box *` child utilities)                                                                         |

Example — a health-checks list that used to stack vertically:

```tsx
// Before (relied on the host's flexbox.scss):
<div className="KustomizationHealthChecks flex column">…</div>

// After (own CSS):
<div className={styles.healthChecks}>…</div>
```

```scss
/* your-component.module.scss */
.healthChecks {
  display: flex;
  flex-direction: column;
}
```

## Bringing your own Tailwind

The host cannot hand its Tailwind to extensions: `packages/core/tailwind.config.js`
sets `content: ["src/**/*.tsx"]` and the host CSS is generated at **host build
time**, while extensions are installed at **runtime** — the host JIT can never
see an extension's class usage, so a class only "works" if core happens to emit
it (the trap [`docs/styling.md`](../styling.md) warns about). But nothing
stops an extension from running **its own** Tailwind v4 build and shipping the
generated utilities in the single CSS asset the host already injects (the loader
appends your sibling `style.css`/`<entry>.css` — see
[Styling and CSS](#styling-and-css)). With three adjustments this composes with
the host's styling model and needs **no host-side changes**.

1. Add `tailwindcss` and `@tailwindcss/vite` as devDependencies and the plugin
   to your Vite config. Keep the single-CSS-asset output the styling section
   above already requires.

2. In your stylesheet entry, import Tailwind **granularly** — theme and
   utilities only, with a per-extension `prefix()`, and **never preflight**:

   ```css
   @layer theme, utilities;
   @import "tailwindcss/theme.css" layer(theme) prefix(myext);
   @import "tailwindcss/utilities.css" layer(utilities) prefix(myext);
   ```

   - **No preflight** (`tailwindcss/preflight.css`): the linked stylesheet
     applies to the whole host document, so preflight would re-reset the entire
     app.
   - **Prefix**: utilities become `myext:flex`, `myext:gap-2`, and the theme
     variables are namespaced too. This keeps two builds (host + extension) from
     emitting the same class name with diverging definitions, and makes it
     impossible to accidentally lean on a host-generated class.
   - **Layers compose**: the host declares the layer order first in `app.scss`,
     so your `@layer utilities` rules merge into the same document layer.
     Unlayered component CSS (including your own CSS Modules) still beats
     utilities, exactly as in core.

3. Bridge the host theme tokens instead of hardcoding colors, mirroring what
   core does in `tailwind.config.js`. `@theme inline` makes the utility emit the
   `var()` reference rather than a build-time value, so it re-themes at runtime:

   ```css
   @theme inline {
     --color-text-primary: var(--textColorPrimary);
     --color-text-accent: var(--textColorAccent);
   }
   ```

   The `var(--…)` custom properties are set on `:root` by the host theme system,
   so `myext:text-text-primary` re-themes automatically.

4. If you need a dark variant, wire it to the real theme mechanism the way
   `app.scss` does — there is no `.dark` class; the host toggles
   `body.theme-light`:

   ```css
   @custom-variant dark (&:where(body:not(.theme-light), body:not(.theme-light) *));
   ```

   Prefer `var(--…)` tokens over `dark:` regardless — they re-theme on their own.

Rules that follow: never use an **unprefixed** Tailwind class expecting the host
to have emitted it; keep utilities in the disposable-layout role (component
styling stays CSS Modules, host public classes stay plain-CSS targets); and for
just a few flex rules, the [plain-CSS mapping](#migrating-off-flexboxscss) above
is still lighter than wiring up a Tailwind build.

## The development loop

In v2 you point Freelens at your package directory and work. **Installing a
directory registers the extension in place**, so there is no packing step, no
symlink, no junction and no `install:dev` script — and none of the Windows
Developer Mode friction that symlinks used to require.

**Rebuilding reloads the extension.** The host watches the entry points your
manifest names — `main` and `renderer`, at their real paths — and when your
bundler rewrites one, it tears the extension down and imports it again in both
processes. There is nothing to press: run your bundler in watch mode and work.

What a reload is, so that what you have to write is clear:

- It is a **full teardown, not a swap**. Your `onDeactivate` runs, your
  disposers run, everything you registered is taken back out, and only then is
  the new build imported and `onActivate` called again. Anything your extension
  leaves behind — a listener on a host object, a timer, an element appended to
  the document — has to be released in `onDeactivate` or in the extension's
  disposers, or it survives the reload and accumulates. Your cluster pages go
  out with the rest, so a reload closes the one that is open: the cluster frame
  falls back to the Cluster page, and you open yours again from the sidebar to
  see the new build.
- One rebuild is **one reload**, including a build with one bundler run per
  entry point, which writes `main` and `renderer` seconds apart. The rule: a
  rebuild starts with the first write to an entry point after the previous
  reload. Once every entry point your manifest names has been written since
  then, the extension reloads 300 ms after the last write. Until then the host
  waits for the others, and reloads with what it has 5 seconds after the first
  write, or 300 ms after the last one if that is later. So a build which writes both entry points within 5
  seconds reloads once, and a rebuild which writes only one of two — a watch
  run of one entry point, say — reloads 5 seconds after that write. A build
  whose runs are further apart than that reloads once per run. In every case
  the host waits for a half-written bundle to settle before importing it.
- Your **stylesheet is re-linked** and the previous one is removed, so your CSS
  does not stack up across reloads.

Three consequences to know:

- An extension installed this way is **unverified by construction**, and is
  shown as development in the UI. Unlike an unverified tarball, it is enabled
  when you register it (see
  [Publishing a checksum](#publishing-a-checksum)). The absence of a
  version-and-digest segment in its path is what identifies it; there is no
  separate flag.
- **Each reload retains the previous module graph.** A module object cannot be
  evicted from a realm's module map, so memory grows with the reload count.
  Deinitialisation still happens properly through `onDeactivate`, but a long
  editing session is a reason to restart the app, not a leak to report.
- **Reloading a `main` entry point needs ESM.** The host imports it under a
  fresh URL each time, which is what makes it a new module — but a CommonJS
  entry point is cached below that by filename, which no URL reaches, and the
  format Node resolved for that path is cached with it. So a `main` once loaded
  as CommonJS is frozen as the module it was for the life of the process, and
  rewriting the file as ESM does not release it either. Ship ESM from `main` if
  you want the development loop; the renderer is ESM by contract and is
  unaffected.

  A rebuild the host cannot reload is **refused, not attempted**: your
  extension goes on running the build it already has, in both processes, and
  main logs which of the two cases it is —

  ```text
  [EXTENSIONS-LOADER]: not reloading "my-extension" after a rebuild: its
  "dist/main.js" entry point was loaded as CommonJS, which Node caches by
  filename for the life of the process, so the running build would stay.
  Restart the application to run it.
  ```

  This costs you the renderer's reload as well: main refuses before it tells
  the renderer anything, deliberately, so that the two processes stay on the
  same build — which means a CommonJS `main` leaves a rebuild of _only_ the
  renderer entry point unreloaded too, and the development loop does not work
  at all until `main` is ESM.

  The other case is having _started_ as ESM and rebuilt as CommonJS, which
  would throw `ReferenceError: module is not defined in ES module scope` from
  inside your bundle — an error naming neither your extension nor the real
  cause. Either way the fix is the same: make `main` ESM (`.mjs`, or `.js` with
  `"type": "module"` in your `package.json`) and restart once. What the host
  goes by is the entry point's file extension, and otherwise your manifest's
  `type` — and, for what is _running_, the format it was actually loaded as,
  which is why changing `type` alone still needs the restart.

Only the files your manifest names are watched, so a rebuild which changes the
manifest itself — a renamed entry point, a new one — needs the application
restarted once.

## Checklist

- [ ] Replace any direct `@freelensapp/*` internal dependency with
      `@freelensapp/extensions` (types only).
- [ ] Import stylesheets normally (side-effect or CSS-module import); drop any
      `?inline` + `<style>` CSS workaround, and make sure your build emits a
      single CSS asset next to the renderer entry.
- [ ] Replace any legacy `flexbox.scss` classes (`flex`, `column`, `gaps`,
      `box`, `grow`, `align-center`, …) with plain CSS in your own stylesheet —
      the host no longer provides them (see
      [Migrating off flexbox.scss](#migrating-off-flexboxscss)). For substantial
      UI you can instead run your own Tailwind build (see
      [Bringing your own Tailwind](#bringing-your-own-tailwind)).
- [ ] Confirm your entrypoints are ESM or CommonJS and, if ESM, that
      `package.json` declares it.
- [ ] Access only the process-appropriate namespace (`Main` in main,
      `Renderer` in the renderer, `Common` in both).
- [ ] Look up every v1 namespace path you use in the
      [v1→v2 rename table](#v1v2-rename-table).
- [ ] Replace any `K8sApi.forRemoteCluster` usage with a direct call to the API
      server — it was removed (see
      [`K8sApi.forRemoteCluster` removed](#k8sapiforremotecluster-removed)).
- [ ] For HTTP to anything other than the cluster, replace any bundled HTTP
      client, and any `globalThis.fetch` in main, with `Main.Util.fetch`, and
      give it to a bundled library in main that takes a `fetch` option — the
      host's client is the one that honours the user's proxy and CA settings.
      In the renderer, use the global `fetch` (see
      [HTTP: `Main.Util.fetch` and the renderer's `fetch`](#http-mainutilfetch-and-the-renderers-fetch)).
- [ ] Replace any client of a catalog cluster built from its `kubeConfigPath`
      — a bundled Kubernetes client, a `fetch` to the API server — with
      `K8sApi.forCluster` / `K8sApi.KubeJsonApi.forCluster`, and run a spawned
      `kubectl` or `helm` with the environment of
      `Main.Shell.getEnvironment(clusterId)`. Such a client works on a plain
      network and ignores the cluster's proxy setting (see
      [Reaching a catalog cluster](#reaching-a-catalog-cluster)).
- [ ] Drop any `undici` dependency added for the `dispatcher` field of
      `reqInit` — the field is gone and `undici` is no longer a declared type
      dependency of `@freelensapp/extensions`.
- [ ] Re-check anything annotated `Response` or `RequestInit` from the DOM
      around `K8sApi.KubeJsonApi` and `reqInit`: the host's fetch types are
      structural now, so `const r: Response = await api.getResponse(...)` no
      longer compiles.
- [ ] Replace any `react-router` / `react-router-dom` usage imported via the
      Freelens bundle, a `Link` with `Renderer.Component.MaybeLink` — the
      `ReactRouter*` re-exports were removed (see
      [Routing: `react-router` re-exports removed](#routing-react-router-re-exports-removed)).
- [ ] Replace any `Renderer.Component.List` usage with your own table — it was
      removed along with the `react-table` dependency behind it (see
      [`Renderer.Component.List` removed](#renderercomponentlist-removed)).
- [ ] Replace any built-in store **class** named from `Renderer.K8sApi`
      (`PodStore`, `CRDStore`, `HPAStore`, …) with the store singleton, with
      `typeof` that singleton in type positions, or with
      `KubeObjectStore<T>` as the base class for your own store (see
      [`Renderer.K8sApi` concrete store classes removed](#rendererk8sapi-concrete-store-classes-removed)).
- [ ] If you declare one `LensExtensionKubeObject` class per version of a CRD,
      list every version in one class or pick one class yourself. In v2 every
      class whose version the cluster serves resolves, so code that walks them
      shows the same objects twice, and no type check catches it (see
      [`Renderer.K8sApi` concrete store classes removed](#rendererk8sapi-concrete-store-classes-removed)).
- [ ] Replace any use of `Renderer.Component.RowProps`, `appMenus`,
      `trayMenus`, `Common.Types.IpcRendererEvent`,
      `Common.Types.IpcMainEvent` or `Common.Types.IpcMainInvokeEvent` — they
      were removed — and type `Renderer.Component.VirtualList` with its own
      `VirtualListAlign` and the scroll event its `onScroll` gets (see
      [Unused members removed](#unused-members-removed)).
- [ ] Move any Node or Electron use out of the renderer — `require()`, a
      builtin import, `Buffer`, `process` — to the replacements in
      [Node and Electron in the renderer](#node-and-electron-in-the-renderer),
      or into main behind `Ipc`, and stop marking the builtins external in the
      renderer build.
- [ ] Build the main entry for Node (`platform: "node"` with Vite 8 or
      Rolldown), so that a bundled CommonJS package can `require()` the
      builtins (see
      [Node and Electron in the renderer](#node-and-electron-in-the-renderer)).
- [ ] Move mobx decorators to standard decorators: drop
      `experimentalDecorators`, write `@observable accessor`, replace the
      namespaced annotations and `comparer.*` with their named exports,
      remove `makeObservable(this)`, and read `this.props` of an `@observer`
      class component only in its `render()` (see
      [MobX 7 and mobx-react 10](#mobx-7-and-mobx-react-10-standard-decorators-only)).
- [ ] Give main, renderer and common code a directory and a `tsconfig.json`
      each, so the type check catches the next Node API in renderer code (see
      [Source layout](#source-layout-one-tsconfig-per-runtime-environment)).
- [ ] Write your `kubeObjectDetailItems` and `kubeObjectMenuItems` with
      `Renderer.K8sApi.detailsFor` and `menuItemFor`, and declare the instance
      `kind` and `apiVersion` of your model classes as literal types, so a
      component typed for another kind or version than its registration's
      fails the type check (see
      [Registering things](#registering-things-declarative-fields)).
- [ ] List in `customResources` the model class of every custom resource your
      extension presents with a sidebar entry and pages of its own, so the
      Custom Resources tree stops listing it a second time; leave out the
      models you only decorate (see
      [Registering things](#registering-things-declarative-fields)).
- [ ] Publish your tarball with a checksum — on a registry, or with a
      `.tgz.sha256` sidecar beside it — so that it is enabled on install (see
      [Publishing a checksum](#publishing-a-checksum)).
- [ ] Load your extension in a v2 build and verify its UI renders through the
      runtime global.

And the two that fail silently rather than loudly, so they need an explicit
check rather than a smoke test:

- [ ] **Bump `engines.freelens` to `^2.0.0` first** — without it the host
      refuses the extension at discovery and nothing else you changed is
      observable.
- [ ] Verify you are on the **host's** React and mobx instances, not copies. A
      second React throws `invalid hook call` when a hook runs; a second mobx
      throws nothing at all — its reactions simply do not fire. Assert on an
      observable the host reacts to rather than eyeballing the UI.

## Publishing a checksum

An extension installed from a tarball which nothing vouches for is installed
**unverified**, and stays **disabled** until the user enables it on the
Extensions page. If you want yours to be enabled on install, publish a
checksum with it:

- **From a registry**, `npm publish` records `dist.integrity` in the package
  metadata, and the host checks the download against it. There is nothing
  more to do.
- **From a URL**, such as a release asset, publish a sidecar at the URL of the
  tarball with `.sha256` appended, e.g. `my-extension-2.0.0.tgz.sha256` next
  to `my-extension-2.0.0.tgz`. It holds the SHA-256 of the tarball, either
  bare or in the `sha256sum` format (`<hex>  my-extension-2.0.0.tgz`). A
  combined listing of several files works too, as long as one of its lines
  names the tarball.
- **From a file**, the host looks for the same sidecar next to the tarball.

A download which does not match its checksum is refused rather than installed
unverified. The checksum proves that the tarball arrived as published, not who
published it: whoever can replace the tarball can replace its sidecar as well.

A directory registered for development is not affected: it is enabled when you
register it (see [The development loop](#the-development-loop)).

## Shipping executables

If your extension ships executables alongside its JavaScript, read
[`docs/extensions/binaries.md`](./binaries.md). In short: the host extracts
them with their mode bits and does nothing else with them, and your main entry
point runs them with `node:child_process`.
