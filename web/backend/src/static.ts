/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import type { ServerResponse } from "node:http";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
};

// Vite writes the build's assets under /assets with a content hash in every
// name, so a given URL's bytes never change and the browser may keep them.
const IMMUTABLE_PREFIX = "/assets/";

/**
 * Serves files from a built frontend directory, falling back to index.html for
 * the renderer's own routes (SPA behavior). Path traversal outside the root is
 * refused. If the directory does not exist (no build yet), a short hint is
 * returned instead of a crash.
 *
 * A request that names a file — anything with an extension other than .html —
 * is never answered with index.html. Serving the page shell under an asset's
 * URL turns a missing file into a confusing parse error in the browser rather
 * than a 404, which is exactly what a stale index.html asks for after a
 * rebuild: the chunk names it holds are gone.
 */
export async function serveStatic(root: string, pathname: string, res: ServerResponse): Promise<void> {
  const rootPath = resolve(root);
  const rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = resolve(join(rootPath, rel));
  // relative() is "" for the root itself, and starts with ".." (or is absolute,
  // on another Windows drive) for anything outside it. A prefix check on the
  // path string would also accept a sibling directory whose name starts with
  // the root's.
  const fromRoot = relative(rootPath, filePath);

  if (fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
    res.writeHead(403).end("Forbidden");
    return;
  }

  const info = await stat(filePath).catch(() => null);

  if (info?.isFile()) {
    const cacheControl = pathname.startsWith(IMMUTABLE_PREFIX)
      ? "public, max-age=31536000, immutable"
      : // The page shell names the hashed assets of one build, so a browser
        // holding an older copy asks for chunks that no longer exist.
        "no-cache";

    res.writeHead(200, {
      "content-type": MIME[extname(filePath)] ?? "application/octet-stream",
      "cache-control": cacheControl,
    });
    createReadStream(filePath).pipe(res);
    return;
  }

  const extension = extname(rel);

  if (extension && extension !== ".html") {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache" });
    res.end(`Not found: ${pathname}`);
    return;
  }

  // A route of the renderer's own router: serve the page and let it route.
  const indexPath = join(root, "index.html");
  const indexInfo = await stat(indexPath).catch(() => null);

  if (!indexInfo) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end(
      `Frontend not built yet. Run "pnpm --filter @freelensapp/web-frontend build", ` +
        `or use the Vite dev server on :4310 during development.`,
    );
    return;
  }

  res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-cache" });
  createReadStream(indexPath).pipe(res);
}
