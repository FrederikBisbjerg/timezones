// @ts-check
// Reads ui-check.json for the contrast and tap-size checks (central fix C7, 11 Dec 2026).
// Plain JavaScript with no dependencies, so the same files run in repos with and without TypeScript.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * @typedef {{ name: string, media?: string, selector?: string }} Theme
 * @typedef {{ text: string, on: string[], min?: number, over?: string, themes?: string[], what?: string }} Pair
 * @typedef {{ css: string[], base?: string, themes?: Theme[], pairs: Pair[] }} ContrastConfig
 * @typedef {{ click?: string, press?: string, wait?: number }} Step
 * @typedef {{ name: string, path?: string, localStorage?: Record<string, string>, steps?: Step[] }} TapState
 * @typedef {{ serve?: string, url?: string, start?: string, startTimeoutMs?: number, widths?: number[],
 *   height?: number, min?: number, targets?: string, exempt?: string[], states?: TapState[] }} TapConfig
 * @typedef {{ contrast?: ContrastConfig, tapSize?: TapConfig }} UiConfig
 */

export const CONFIG_FILE = 'ui-check.json';

/**
 * Value of a `--name value` command-line option, or undefined.
 * @param {string[]} argv
 * @param {string} name
 */
export function option(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/**
 * Loads the config named by `--config`, or ui-check.json in the working folder. Returns null when the file is missing
 * (a repo without a UI has nothing to check). Throws on bad JSON or a wrong shape, naming the field.
 * @param {string[]} argv
 * @returns {{ path: string, config: UiConfig } | null}
 */
export function loadConfig(argv) {
  const path = resolve(option(argv, '--config') ?? CONFIG_FILE);
  if (!existsSync(path)) return null;
  /** @type {unknown} */
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${path}: expected an object`);
  const config = /** @type {UiConfig} */ (raw);
  const c = config.contrast;
  if (c) {
    need(Array.isArray(c.css) && c.css.length > 0, 'contrast.css: list at least one file');
    need(Array.isArray(c.pairs) && c.pairs.length > 0, 'contrast.pairs: list at least one pair');
    c.pairs.forEach((p, i) => {
      need(typeof p.text === 'string', `contrast.pairs[${i}].text: a token (--name) or a colour`);
      need(Array.isArray(p.on) && p.on.length > 0, `contrast.pairs[${i}].on: list at least one ground`);
    });
  }
  const t = config.tapSize;
  if (t) {
    need(Boolean(t.serve || t.url), 'tapSize: give "serve" (a folder) or "url" (a running server)');
    for (const [i, s] of (t.states ?? []).entries())
      need(typeof s.name === 'string', `tapSize.states[${i}].name: required`);
  }
  return { path, config };
}

/**
 * @param {boolean} ok
 * @param {string} message
 */
function need(ok, message) {
  if (!ok) throw new Error(`${CONFIG_FILE}: ${message}`);
}
