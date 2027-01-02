# Threat model

Freelens is an Electron desktop application: a client for Kubernetes clusters.
A user adds clusters from kubeconfig files and then browses and edits their
resources, opens shells and port-forwards, runs Helm, and installs extensions.
This document tells the scanner what matters, where untrusted input enters, and
how we rate severity.

## What the application is

- **main** is the Node/Electron process. It holds the user's credentials, runs
  `kubectl`, `helm` and `freelens-k8s-proxy` as child processes, and runs a
  local proxy that talks to the clusters.
- **renderer** is the UI. It is a browser page with `nodeIntegration` on and
  `contextIsolation` off, so a scripting bug in a renderer page runs with the
  full rights of the application. Each cluster's views load in a cross-origin
  `<clusterId>.renderer.freelens.app` iframe.
- **freelens-k8s-proxy** is a separate Go process, one per connected cluster. It
  loads the user's kubeconfig, adds the credentials to the requests of the local
  proxy and forwards them to the API server. It is a part of Freelens and **fully
  in scope**, although it has a repository of its own,
  `freelensapp/freelens-k8s-proxy`. Its source is in the image of the scanner at
  `/freelens-k8s-proxy`, outside `/src`, at the version the application bundles.
  Say in a report which of the two repositories it is about, and make a patch
  against that one.

The code under `packages/core/src/main`, `.../renderer` and `.../common` is the
bulk of the application. `freelens/src` wires it into Electron.

## The attacker we care about

In order of how much it would worry us:

1. **A hostile cluster, or a hostile object in an otherwise trusted cluster.**
   The user points Freelens at clusters they do not fully control (a shared
   cluster, a customer's cluster, a cluster whose other users are not trusted).
   Every value the application reads back from a cluster is untrusted:
   names, labels, annotations, `managedFields`, status, log lines, container
   output, CRD definitions and the objects of a CRD, Helm chart metadata and
   READMEs, and the printer columns a CRD defines.
   A finding where such a value leads to code execution in Freelens, to reading
   a file off the user's machine, or to acting on another cluster, is the most
   serious kind.

2. **A malicious or booby-trapped kubeconfig.** A kubeconfig can name an `exec`
   credential plugin, which is a command line Freelens will run. A user may be
   given one, as a file or as text to paste. That the plugin runs once the user
   connects to the cluster is how kubeconfigs work, and not a finding. A
   kubeconfig that runs a command or reaches a server before the user connects,
   or does anything `kubectl` would not do with the same file, is one.

3. **Another local user, or a confined local process, on the same machine.**
   The local proxy listens on loopback, and loopback is shared between all users
   of a host. We have already fixed a family of issues here (see below); the
   proxy now requires a per-run token and checks the request's host and origin.
   A way to reach a cluster, read a credential, or run a command through the
   local proxy or through a temp file **without that token**, or a predictable
   or world-readable path where a secret or a kubeconfig lands, is a finding.

4. **A malicious extension.** Out of scope as code execution: extensions run
   with the application's own rights by design, and the user is warned to
   install only extensions they trust. In scope is the boundary around
   installing one: integrity and authenticity checks on the download, path
   traversal when the tarball is unpacked, and the confirmation step on a
   `freelens://.../extensions/install/...` deep link. A way to install or
   activate an extension the user did not choose, or to write outside the
   extension's own directory while unpacking, is a finding.

5. **A web page the user visits in their normal browser.** The proxy serves TLS
   with a certificate the browser does not trust, which blocks a plain web page
   or a DNS-rebinding attack from reaching it. A finding that gets around that
   (a route reachable over plain HTTP, a response that a browser is allowed to
   read cross-origin) matters because it needs no local foothold.

## Where untrusted input enters

- **The local proxy** (`packages/core/src/main/freelens-proxy/`): an HTTP/2 (and
  HTTP/1.1) server on `127.0.0.1`. The token, host and origin checks, and which
  routes are deliberately served without the token (the renderer's static files
  and `/version`), decide what an unauthenticated local caller can reach. The
  router matches the same normalized path the checks use.
- **The proxy's routes** (`packages/core/src/main/routes/`): applying and
  patching manifests, Helm install/upgrade/rollback/uninstall, port-forwards,
  metrics, and reading a service-account kubeconfig. These act on a cluster with
  the user's credentials.
- **freelens-k8s-proxy** (`/freelens-k8s-proxy`): an HTTPS server on
  `127.0.0.1`, with a certificate and a random path prefix that main gives it in
  the environment. The prefix is all that keeps another local process from using
  the user's credentials there. Requests go through the proxy handler of
  `kubectl`, except the upgrades (exec, attach, port-forward), which
  `upgrade_proxy.go` pipes over a connection of its own: how it checks the
  certificate of the API server, goes through an HTTP or SOCKS proxy, and copies
  headers and credentials is our code. The answers of the API server are
  untrusted. `credential.go` prints the token of the local proxy for `kubectl`
  and `helm`, and must not reveal it anywhere else.
- **Kubeconfig handling** (`packages/core/src/main/kube-helpers.ts`,
  `.../kubeconfig-manager/`, `.../catalog-sources/kubeconfig-sync/`,
  `features/add-cluster/`): parsing, syncing and writing kubeconfigs, and the
  proxy kubeconfig written for the child tools with an `exec` credential plugin.
- **Data from a cluster rendered in the UI** (`packages/core/src/renderer`):
  Markdown and Helm READMEs (sanitized through DOMPurify), log output
  (ANSI to HTML, then DOMPurify), external links, and the columns and details of
  custom resources, which follow what their CRD defines.
- **Child processes** (`packages/core/src/main`): `kubectl`, `helm`,
  `freelens-k8s-proxy`, port-forward, the terminal sessions and shell-sync. Programs get
  their arguments as arrays, and only the terminals and shell-sync start a shell. A string from a cluster that reaches a shell, or becomes an option of a
  program, is a finding.
- **Extension install** (`packages/core/src/renderer/components/extensions/`,
  `features/extensions/`): download from a registry, a URL, a local file or the
  marketplace; checksum and signature verification; tarball extraction.
- **IPC between renderer and main** (`@freelensapp/messaging` channels): the
  channels that carry a path or a resource to act on. The renderer has
  Node, so it is not a trust boundary by itself, but a channel that the content
  of a cluster can drive is a finding.
- **Deep links** (`freelens://`): navigation within the app and a confirmed
  extension install.

## Out of scope

- Vulnerabilities in `kubectl`, `helm` or Kubernetes itself, and in the code of
  the bundled `kubectl` and `helm`; report those upstream. How Freelens
  downloads, pins and verifies them is in scope.
- An installed extension behaving maliciously (extensions are trusted code).
- Anything the user's own kubeconfig already permits: Freelens acts on a cluster
  with the credentials the user gave it, and runs the `exec` plugins that
  kubeconfig configures.
- Attacks that require control of the user's OS account or the machine.
- Denial of service through a single oversized or deeply nested cluster object
  that only slows or crashes the one view showing it. A parser or a conversion
  that a cluster can drive into unbounded memory or a hang of the whole
  application is in scope.

## How we rate severity

Severity is about what an attacker gains and how much they must already have.

- **Critical**: code execution on the user's machine, or reading arbitrary
  files off it, driven by data from a cluster the user only browses, or by a
  kubeconfig the user added but did not connect to, with no other local access
  needed. Also: a confined, network-capable local process with no account of
  its own gaining the user's rights on their clusters.
- **High**: the same code execution or file read, but needing a condition that
  is plausible rather than automatic (a specific user action, a race, a second
  local user). Reaching a cluster with the user's credentials, or reading a
  credential or a service-account token, through the local proxy without its
  token. Script execution in a renderer page from cluster data (stored XSS),
  since the renderer has Node: rate it High, or Critical if it needs no user
  interaction at all. Another local user planting or
  replacing a kubeconfig or a program that Freelens then uses, also when it
  takes a race.
- **Medium**: a leak of information that is sensitive but not a credential (for
  example a cluster's internal data to another local user), a predictable or
  loosely permissioned temp path that exposes no credential and runs nothing, a
  missing or
  weakened integrity check on a download, or a bypass that still needs the user
  to be socially engineered into a specific multi-step action.
- **Low**: a weakness that hardens the application but that we cannot see an
  attacker turning into one of the above: a defence-in-depth gap, a check that
  is redundant today, a value logged that should not be.

Raise a rating when the blast radius crosses a trust boundary: a bug that
reaches **every cluster in the catalog**, or a cluster the user has not
connected in this session, or that mints or refreshes a real cloud token
through a credential helper, is worse than one confined to the object or cluster
in front of the user.

A patch that silently drops an unsaved edit, returns an inconsistent order from
a comparator, or changes what a function in the extension API
(`Common`/`Main`/`Renderer`, and everything they re-export) returns is a
correctness regression, not a security fix; prefer the narrow fix.

## Things already fixed (do not re-report as new)

These were found and fixed; the current `main` and the latest release carry the
fixes. Point them out only if the code on the scanned branch still has them.

- The local proxy once forwarded Kubernetes API requests to the cluster with the
  user's credentials for **any** loopback caller, with no authentication. It now
  requires a per-run random token, checked in constant time, plus host and
  origin checks, before anything reaches a cluster.
- The token check was then reachable with a non-canonical request target
  (`/./api/...`, an absolute-form target, and similar). The router now decides
  the token requirement on the same normalized path it routes by.
- The proxy kubeconfig was written into the shared temp directory under a
  predictable name. It now lives in a per-user application-data directory created
  `0o700`, with the file `0o600`.

## How to exercise it

The application needs a display; start it headless with Xvfb (and D-Bus). Our
integration tests drive the packaged app through Playwright's Electron API; the
image of the scanner has the unpackaged build instead, started from `freelens/`:

```sh
mkdir -p /tmp/profile
FREELENS_INTEGRATION_TESTING_DIR=/tmp/profile dbus-run-session -- \
  xvfb-run -a pnpm start:electron --integration-testing
```

The variable names the directory of a throwaway profile, and the DevTools
protocol listens on port 9223. The unit tests
(`pnpm test:unit`) run without a cluster or a display and exercise the main and
renderer logic directly. In `/freelens-k8s-proxy`, `go test ./...` runs the
proxy against test servers that stand in for the API server. There is no
cluster in the image: a small HTTP server that answers as the Kubernetes API,
with a kubeconfig that points at it, stands in for a hostile one.
