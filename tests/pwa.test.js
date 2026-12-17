// Static checks for the PWA wiring: a typo here only shows up offline, on a phone, much later.
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";

/** @param {string} path */
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
/** @param {string} path */
const exists = (path) => access(new URL(`../${path}`, import.meta.url)).then(() => true, () => false);

test("every app-shell file the service worker precaches exists", async () => {
  const sw = await read("sw.js");
  const list = /const APP_SHELL = \[([\s\S]*?)\];/.exec(sw)?.[1];
  assert.ok(list, "APP_SHELL not found in sw.js");
  const files = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "").filter((f) => f !== "./");
  assert.ok(files.length > 5);
  for (const file of files) assert.ok(await exists(file), `missing: ${file}`);
});

test("every JS module the app loads is precached", async () => {
  const sw = await read("sw.js");
  for (const file of ["js/app.js", "js/config.js", "js/model.js", "js/store.js", "css/style.css"]) {
    assert.ok(sw.includes(`"${file}"`), `${file} is not in APP_SHELL`);
  }
});

test("the manifest is valid and its icons exist", async () => {
  const manifest = JSON.parse(await read("manifest.webmanifest"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  for (const icon of manifest.icons) assert.ok(await exists(icon.src), `missing icon: ${icon.src}`);
  assert.ok(manifest.icons.some((/** @type {{ sizes: string }} */ i) => i.sizes === "512x512"));
});

test("index.html links the manifest and sets a strict CSP", async () => {
  const html = await read("index.html");
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? "";
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, "no inline scripts");
  assert.doesNotMatch(html, /\son[a-z]+="/, "no inline event handlers");
});
