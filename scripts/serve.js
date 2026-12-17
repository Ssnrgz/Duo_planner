// Minimal static file server for local development and the e2e tests (no dependencies).
// Usage: node scripts/serve.js [port]
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8080);

/** @type {Record<string, string>} */
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

/** Only these top-level paths are served; never node_modules, tests, dotfiles… */
const PUBLIC = /^\/(?:index\.html|sw\.js|manifest\.webmanifest|(?:css|js|icons|docs)\/[\w./-]+)$/;

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const rel = path === "/" ? "/index.html" : path;
  const file = normalize(join(ROOT, rel));
  if (!PUBLIC.test(rel) || !file.startsWith(ROOT + sep) || rel.includes("..")) {
    res.writeHead(404).end("Not found");
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(PORT, "127.0.0.1", () => console.warn(`DuoPlanner: http://127.0.0.1:${PORT}`));
