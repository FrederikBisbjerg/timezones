// @ts-check
// Tap-size check (central fix C7, 11 Dec 2026): opens the app in headless Chrome at phone widths, walks the states in
// ui-check.json (a dialog opened, a sheet shown) and fails when a visible control is under min x min CSS px (44).
// No dependencies: it drives Chrome for Testing from the Playwright cache over the DevTools protocol, with Node's own
// WebSocket. It needs a browser, so it runs locally (npm run check, pre-push hook) and skips in CI.
// Usage: node scripts/ui-check/tap-size.mjs [--config ui-check.json] [--list] [--require-browser]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';

/**
 * @typedef {import('./config.mjs').TapConfig} TapConfig
 * @typedef {{ name: string, w: number, h: number }} Control
 * @typedef {{ name: string, sizes: string[], states: Set<string>, count: number, small: boolean }} Small
 */

export const DEFAULT_TARGETS = [
  'a[href]',
  'button',
  'input:not([type=hidden]):not([hidden])',
  'select',
  'textarea',
  'summary',
  'label:has(> input[hidden], > input[type=file])',
  '[role=button]',
  '[role=tab]',
  '[role=link]',
  '[role=checkbox]',
  '[role=switch]',
  '[role=menuitem]',
  '[role=option]',
].join(', ');

/**
 * Chrome for Testing (or its headless shell) from the Playwright cache, or $CHROME_EXE. Never the installed Google
 * Chrome: killed runs of it leave app copies behind on macOS. Null when none is found.
 * @returns {string | null}
 */
export function findChrome() {
  if (process.env.CHROME_EXE) return existsSync(process.env.CHROME_EXE) ? process.env.CHROME_EXE : null;
  const caches = [join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright')];
  const builds = [
    ['chromium', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'],
    ['chromium', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'],
    ['chromium', 'chrome-linux64/chrome'],
    ['chromium', 'chrome-linux/chrome'],
    ['chromium_headless_shell', 'chrome-headless-shell-mac-arm64/chrome-headless-shell'],
    ['chromium_headless_shell', 'chrome-headless-shell-linux64/chrome-headless-shell'],
  ];
  for (const cache of caches.filter((c) => existsSync(c))) {
    const dirs = readdirSync(cache);
    for (const [kind, exe] of builds) {
      const newest = dirs
        .filter((d) => new RegExp(`^${kind}-\\d+$`).test(d))
        .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
      for (const d of newest) if (existsSync(join(cache, d, exe ?? ''))) return join(cache, d, exe ?? '');
    }
  }
  return null;
}

const TYPES = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
});

/**
 * Serves a folder on 127.0.0.1 (a no-build app as it is published).
 * @param {string} folder
 * @returns {Promise<{ url: string, close: () => void }>}
 */
function serveFolder(folder) {
  const root = resolve(folder);
  const server = createServer((req, res) => {
    let file = resolve(root, `.${decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)}`);
    if (file !== root && !file.startsWith(root + sep)) return void res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      ok({ url: `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`, close: () => server.close() });
    }),
  );
}

/**
 * Starts `command` (e.g. "npm run dev") and waits until `url` answers.
 * @param {string} command
 * @param {string} url
 * @param {number} timeoutMs
 */
async function startServer(command, url, timeoutMs) {
  const child = spawn(command, { shell: true, detached: true, stdio: 'ignore' });
  const stop = () => {
    try {
      if (child.pid) process.kill(-child.pid);
    } catch {}
  };
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      await fetch(url);
      return stop;
    } catch {
      await sleep(300);
    }
  }
  stop();
  throw new Error(`"${command}" did not serve ${url} within ${timeoutMs} ms`);
}

/** @param {number} ms */
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Minimal DevTools-protocol client over one browser WebSocket, with flat sessions. */
class Cdp {
  /** @param {WebSocket} ws */
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    /** @type {Map<number, { ok: (v: any) => void, fail: (e: Error) => void }>} */
    this.pending = new Map();
    /** @type {((m: any) => void)[]} */
    this.listeners = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      const p = m.id ? this.pending.get(m.id) : undefined;
      if (p) {
        this.pending.delete(m.id);
        if (m.error) p.fail(new Error(`${m.error.message} (${m.error.code})`));
        else p.ok(m.result);
      } else for (const l of this.listeners) l(m);
    });
  }
  /**
   * @param {string} method
   * @param {object} [params]
   * @param {string} [sessionId]
   * @returns {Promise<any>}
   */
  send(method, params = {}, sessionId = undefined) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((ok, fail) => this.pending.set(id, { ok, fail }));
  }
  /**
   * @param {string} method
   * @param {string} sessionId
   * @param {number} timeoutMs
   */
  waitFor(method, sessionId, timeoutMs) {
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`timed out waiting for ${method}`)), timeoutMs);
      const l = (/** @type {any} */ m) => {
        if (m.method !== method || m.sessionId !== sessionId) return;
        clearTimeout(timer);
        this.listeners = this.listeners.filter((x) => x !== l);
        ok(m.params);
      };
      this.listeners.push(l);
    });
  }
}

/**
 * Launches headless Chrome with a throwaway profile and connects to it.
 * @param {string} exe
 */
async function launch(exe) {
  const profile = mkdtempSync(join(tmpdir(), 'ui-tap-'));
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run'];
  const proc = spawn(exe, [...args, '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const wsUrl = await new Promise((ok, fail) => {
    let err = '';
    const timer = setTimeout(() => fail(new Error(`Chrome did not start: ${err.slice(-300)}`)), 20000);
    proc.stderr.on('data', (d) => {
      err += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) {
        clearTimeout(timer);
        ok(m[1]);
      }
    });
    proc.on('exit', () => fail(new Error(`Chrome exited: ${err.slice(-300)}`)));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, fail) => {
    ws.addEventListener('open', ok);
    ws.addEventListener('error', () => fail(new Error('could not connect to Chrome')));
  });
  const close = async () => {
    ws.close();
    const exited = new Promise((ok) => proc.once('exit', ok));
    proc.kill();
    await Promise.race([exited, sleep(3000)]);
    rmSync(profile, { recursive: true, force: true });
  };
  return { cdp: new Cdp(ws), close };
}

const KEYS = /** @type {Record<string, { code: string, windowsVirtualKeyCode: number }>} */ ({
  Escape: { code: 'Escape', windowsVirtualKeyCode: 27 },
  Enter: { code: 'Enter', windowsVirtualKeyCode: 13 },
  Tab: { code: 'Tab', windowsVirtualKeyCode: 9 },
  ArrowLeft: { code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { code: 'ArrowRight', windowsVirtualKeyCode: 39 },
});

/**
 * Runs in the page: sizes of the visible controls (inside the top modal dialog, when one is open).
 * Inline links inside running text are left out (WCAG 2.5.8 inline exception).
 * @param {string} targets
 * @param {string} exempt
 * @returns {Control[]}
 */
function measureInPage(targets, exempt) {
  const page = /** @type {any} */ (globalThis); // runs in the browser: document and getComputedStyle exist there
  // Open modal dialogs: the one holding the focus (the one opened last), else the last in the page.
  const modals = [...page.document.querySelectorAll('dialog:modal')];
  const scope = modals.find((d) => d.contains(page.document.activeElement)) ?? modals.at(-1) ?? page.document;
  /** @type {Control[]} */
  const out = [];
  for (const el of scope.querySelectorAll(targets)) {
    if ((exempt && el.matches(exempt)) || el.closest('[inert]')) continue;
    const cs = page.getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const text = (el.textContent ?? '').trim();
    const parentText = (el.parentElement?.textContent ?? '').trim();
    if (el.tagName === 'A' && cs.display === 'inline' && parentText.length > text.length) continue;
    const label = (el.getAttribute('aria-label') ?? text).replace(/\s+/g, ' ').slice(0, 24);
    const id = el.id ? `#${el.id}` : '';
    const cls = [...el.classList].map((/** @type {string} */ c) => `.${c}`).join('');
    out.push({ name: `${el.tagName.toLowerCase()}${id}${cls} "${label}"`, w: r.width, h: r.height });
  }
  return out;
}

/**
 * @param {Cdp} cdp
 * @param {string} sessionId
 * @param {string} expression
 */
async function evaluate(cdp, sessionId, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

/**
 * Measures every state at every width in a fresh browser context (no storage carried between states).
 * @param {TapConfig} config
 * @param {string} exe
 * @returns {Promise<{ measured: number, small: Small[], all: Map<string, Small> }>}
 */
export async function runTapCheck(config, exe) {
  const min = config.min ?? 44;
  const widths = config.widths ?? [360, 390];
  const states = config.states?.length ? config.states : [{ name: 'start' }];
  const targets = config.targets ?? DEFAULT_TARGETS;
  const exempt = (config.exempt ?? []).join(', ');
  const served = config.serve ? await serveFolder(config.serve) : null;
  const stopStart =
    config.start && config.url ? await startServer(config.start, config.url, config.startTimeoutMs ?? 30000) : null;
  const base = served?.url ?? config.url ?? '';
  const { cdp, close } = await launch(exe);
  /** @type {Map<string, Small>} */
  const all = new Map();
  let measured = 0;
  try {
    for (const state of states) {
      for (const width of widths) {
        const { browserContextId } = await cdp.send('Target.createBrowserContext');
        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        const metrics = { width, height: config.height ?? 800, deviceScaleFactor: 2, mobile: true };
        await cdp.send('Page.enable', {}, sessionId);
        await cdp.send('Emulation.setDeviceMetricsOverride', metrics, sessionId);
        const seed = Object.entries(state.localStorage ?? {})
          .map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
          .join('');
        if (seed)
          await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `try{${seed}}catch(e){}` }, sessionId);
        const loaded = cdp.waitFor('Page.loadEventFired', sessionId, 20000);
        await cdp.send('Page.navigate', { url: new URL(state.path ?? '', base).href }, sessionId);
        await loaded;
        await evaluate(cdp, sessionId, 'document.fonts.ready.then(() => true)');
        for (const [i, s] of (state.steps ?? []).entries()) {
          const where = `state "${state.name}", step ${i + 1}`;
          if (s.click) {
            const hit = await evaluate(
              cdp,
              sessionId,
              `(() => { const el = document.querySelector(${JSON.stringify(s.click)}); if (el) el.click(); return !!el; })()`,
            );
            if (!hit) throw new Error(`${where}: nothing matches ${s.click}`);
          }
          if (s.press) {
            const key = { key: s.press, ...(KEYS[s.press] ?? {}) };
            await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key }, sessionId);
            await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key }, sessionId);
          }
          await sleep(s.wait ?? 350);
        }
        /** @type {Control[]} */
        const controls = await evaluate(
          cdp,
          sessionId,
          `(${measureInPage.toString()})(${JSON.stringify(targets)}, ${JSON.stringify(exempt)})`,
        );
        measured += controls.length;
        for (const c of controls) {
          const row = all.get(c.name) ?? { name: c.name, sizes: [], states: new Set(), count: 0, small: false };
          const size = `${width}px: ${Math.round(c.w)}x${Math.round(c.h)}`;
          if (!row.sizes.includes(size)) row.sizes.push(size);
          row.states.add(state.name);
          row.count = Math.max(row.count, controls.filter((x) => x.name === c.name).length);
          row.small ||= c.w < min || c.h < min;
          all.set(c.name, row);
        }
        await cdp.send('Target.disposeBrowserContext', { browserContextId });
      }
    }
  } finally {
    await close();
    served?.close();
    stopStart?.();
  }
  return { measured, small: [...all.values()].filter((r) => r.small), all };
}

/** @param {Small} r */
const describe = (r) =>
  `  ${r.name}${r.count > 1 ? ` x${r.count}` : ''}  ${r.sizes.join(', ')}  (${[...r.states].join(', ')})`;

async function main() {
  const argv = process.argv.slice(2);
  const loaded = loadConfig(argv);
  const config = loaded?.config.tapSize;
  if (!config) return console.log('tap-size: no ui-check.json with a "tapSize" section; nothing to check');
  if (process.env.CI && !argv.includes('--require-browser'))
    return console.log(
      'tap-size: skipped in CI (needs a browser; runs locally in npm run check and the pre-push hook)',
    );
  const exe = findChrome();
  if (!exe) {
    const msg = 'tap-size: no Chrome for Testing found (npx playwright install chromium, or set CHROME_EXE)';
    if (argv.includes('--require-browser')) throw new Error(msg);
    return console.log(`${msg}; skipped`);
  }
  const min = config.min ?? 44;
  const { measured, small, all } = await runTapCheck(config, exe);
  const states = config.states?.length ?? 1;
  const widths = (config.widths ?? [360, 390]).join(' and ');
  console.log(`tap-size: ${all.size} controls (${measured} measurements) in ${states} states at ${widths} px`);
  if (argv.includes('--list')) for (const r of all.values()) console.log(describe(r));
  if (small.length) {
    console.error(`tap-size: ${small.length} controls under ${min}x${min} px:`);
    for (const r of small) console.error(describe(r));
    process.exit(1);
  }
  console.log(`tap-size: all at least ${min}x${min} px`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((e) => {
    console.error(`tap-size: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
