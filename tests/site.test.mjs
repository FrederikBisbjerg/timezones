// @ts-check
// Site checks: the service worker is whole and caches every site file, the data tables hold only valid zones,
// the page keeps its CSP and has no inline script, and code files stay within the size limits.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const sw = read("sw.js");
const html = read("index.html");
const FILES = JSON.parse((sw.match(/const FILES = (\[[\s\S]*?\]);/) || [])[1] || "null");

test("sw.js is not empty and has install, activate and fetch handlers", () => {
  assert.ok(sw.trim().length > 0, "sw.js is empty");
  for (const ev of ["install", "activate", "fetch"]) assert.match(sw, new RegExp(`addEventListener\\("${ev}"`), ev);
  assert.match(sw, /const VERSION = "tz-v\d+";/);
  assert.ok(Array.isArray(FILES) && FILES.length > 0, "FILES list not found");
});

test("every file in FILES exists", () => {
  for (const f of FILES) assert.ok(existsSync(join(ROOT, f === "./" ? "index.html" : f)), `${f} is in FILES but missing`);
});

test("every local file the page, the manifest and the root folder serve is in FILES", () => {
  const local = (u) => !/^(https?:|data:|#|mailto:)/.test(u);
  const fromHtml = [...html.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter(local);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  const fromManifest = manifest.icons.map((i) => i.src);
  const rootScripts = readdirSync(ROOT).filter((f) => f.endsWith(".js") && f !== "sw.js");
  for (const f of [...fromHtml, ...fromManifest, ...rootScripts]) assert.ok(FILES.includes(f), `${f} is served but not in FILES`);
});

test("time.js loads before app.js", () => {
  const order = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.ok(order.indexOf("time.js") > -1 && order.indexOf("time.js") < order.indexOf("app.js"), order.join(", "));
});

test("every zone ID in data.js is a valid IANA zone", () => {
  const { ZONES, EXTRA_CITIES, COUNTRIES } = vm.runInNewContext(read("data.js") + ";({ ZONES, EXTRA_CITIES, COUNTRIES })");
  const ids = [...ZONES.map((z) => z.zoneID), ...EXTRA_CITIES.map((c) => c.zoneID), ...Object.keys(COUNTRIES)];
  const invalid = ids.filter((id) => {
    try { new Intl.DateTimeFormat("en-US", { timeZone: id }); return false; } catch { return true; }
  });
  assert.deepEqual(invalid, []);
  assert.ok(ZONES.length > 0 && EXTRA_CITIES.length > 0 && Object.keys(COUNTRIES).length > 0);
});

test("index.html has the CSP and referrer tags, and no inline script or event handler", () => {
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'self';[^"]*">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter((m) => !/\ssrc=/.test(m[1]) || m[2].trim());
  assert.equal(inline.length, 0, "inline <script> found");
  for (const f of ["index.html", "app.js"]) assert.doesNotMatch(read(f), /<[a-z][^>]*\son[a-z]+\s*=/i, `inline event handler in ${f}`);
});

test("code files stay under 600 lines and 40 KB, with no line over 200 characters", () => {
  const skip = new Set([".git", "node_modules", "_site"]);
  const walk = (dir) => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (skip.has(f)) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(m?js|html|ya?ml|json|webmanifest)$/.test(f) ? [p] : [];
  });
  const problems = [];
  for (const p of walk(ROOT)) {
    const text = readFileSync(p, "utf8"), lines = text.split("\n"), name = p.slice(ROOT.length);
    if (lines.length > 600) problems.push(`${name}: ${lines.length} lines`);
    if (Buffer.byteLength(text) > 40 * 1024) problems.push(`${name}: over 40 KB`);
    lines.forEach((l, i) => { if (l.length > 200) problems.push(`${name}:${i + 1}: ${l.length} characters`); });
  }
  assert.deepEqual(problems, []);
});
