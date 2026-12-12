// @ts-check
// Contrast check (central fix C7, 11 Dec 2026): reads the colour tokens from the stylesheets named in ui-check.json,
// per theme, and fails when a text/ground pair is under its minimum (WCAG 2.x: 4.5 for text, 3 for large text and
// for marks such as focus rings). Plain Node, no dependencies, no browser: it runs in CI.
// Usage: node scripts/ui-check/contrast.mjs [--config ui-check.json] [--list]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';

/**
 * @typedef {{ r: number, g: number, b: number, a: number }} Rgba
 * @typedef {{ at: string[], selectors: string[], vars: Map<string, string> }} Block
 * @typedef {{ theme: string, text: string, on: string, ratio: number, min: number, what?: string }} Result
 */

const NAMED = /** @type {Record<string, Rgba>} */ ({
  white: { r: 255, g: 255, b: 255, a: 1 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  transparent: { r: 0, g: 0, b: 0, a: 0 },
});

/** @param {string} s */
const norm = (s) => s.replace(/["']/g, '').replace(/\s+/g, ' ').trim();
/** @param {string} s */
const normMedia = (s) => s.toLowerCase().replace(/[\s()]/g, '');

/**
 * Splits CSS into rule blocks with their custom properties (`--name: value`) and the at-rules around them.
 * Comments, strings and parentheses are respected; nested rules inside a selector block are not supported.
 * @param {string} css
 * @returns {Block[]}
 */
export function cssBlocks(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  /** @type {Block[]} */
  const blocks = [];
  /** @type {{ prelude: string, vars: Map<string, string> }[]} */
  const stack = [];
  let buf = '';
  let quote = '';
  let paren = 0;
  const declare = () => {
    const top = stack.at(-1);
    const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*(?:!important)?\s*$/.exec(buf);
    if (top && m?.[1] && m[2] !== undefined) top.vars.set(m[1], m[2]);
    buf = '';
  };
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
      buf += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === '(' || ch === ')') {
      paren += ch === '(' ? 1 : -1;
      buf += ch;
    } else if (paren > 0) buf += ch;
    else if (ch === '{') {
      stack.push({ prelude: buf.trim(), vars: new Map() });
      buf = '';
    } else if (ch === ';') declare();
    else if (ch === '}') {
      declare();
      const b = stack.pop();
      if (b && !b.prelude.startsWith('@')) {
        const at = stack.filter((s) => s.prelude.startsWith('@')).map((s) => s.prelude);
        blocks.push({ at, selectors: b.prelude.split(',').map(norm), vars: b.vars });
      }
    } else buf += ch;
  }
  return blocks;
}

/**
 * CSS of a file: the file itself, or the contents of its <style> blocks (HTML, or pages built in TypeScript).
 * @param {string} path
 */
export function readCss(path) {
  const text = readFileSync(path, 'utf8');
  if (path.endsWith('.css')) return text;
  const styles = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  if (!styles.length) throw new Error(`${path}: no <style> block; list a .css file or use literal colours`);
  return styles.join('\n');
}

/**
 * Tokens of one theme: top-level `base` blocks (default `:root`), then the theme's own blocks on top, in source order.
 * @param {Block[]} blocks
 * @param {{ media?: string, selector?: string }} theme
 * @param {string} [base]
 */
export function themeTokens(blocks, theme, base = ':root') {
  /** @type {Map<string, string>} */
  const vars = new Map();
  const add = (/** @type {Block} */ b) => {
    for (const [k, v] of b.vars) vars.set(k, v);
  };
  for (const b of blocks) if (!b.at.length && b.selectors.includes(norm(base))) add(b);
  const sel = norm(theme.selector ?? base);
  const media = theme.media ? normMedia(theme.media) : '';
  for (const b of blocks) {
    if (!b.selectors.includes(sel)) continue;
    if (media ? b.at.some((a) => normMedia(a).includes(media)) : theme.selector && !b.at.length) add(b);
  }
  return vars;
}

/**
 * Index of the parenthesis that closes the one opened just before `from`.
 * @param {string} s
 * @param {number} from
 */
function closing(s, from) {
  let depth = 1;
  for (let i = from; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return i;
  }
  throw new Error(`unbalanced parentheses in "${s}"`);
}

/**
 * Splits on commas that are not inside parentheses.
 * @param {string} s
 */
function topLevelSplit(s) {
  const parts = [''];
  let depth = 0;
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += ch;
  }
  return parts.map((p) => p.trim());
}

/**
 * Replaces every var(--x, fallback) with its value from `vars`, recursively.
 * @param {string} value
 * @param {Map<string, string>} vars
 * @param {number} [depth]
 * @returns {string}
 */
export function resolveVars(value, vars, depth = 0) {
  if (depth > 20) throw new Error(`var() loop in "${value}"`);
  const at = value.indexOf('var(');
  if (at < 0) return value;
  const end = closing(value, at + 4);
  const [name = '', ...fallback] = topLevelSplit(value.slice(at + 4, end));
  const found = vars.get(name) ?? (fallback.length ? fallback.join(',') : undefined);
  if (found === undefined) throw new Error(`${name} is not defined`);
  const inner = resolveVars(found, vars, depth + 1);
  return resolveVars(value.slice(0, at) + inner + value.slice(end + 1), vars, depth + 1);
}

/**
 * @param {string} s a number or a percentage of `full`
 * @param {number} full
 */
function num(s, full) {
  const n = Number.parseFloat(s);
  if (Number.isNaN(n)) throw new Error(`not a number: "${s}"`);
  return s.trim().endsWith('%') ? (n / 100) * full : n;
}

/**
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @returns {[number, number, number]}
 */
function hslToRgb(h, s, l) {
  const f = (/** @type {number} */ n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/**
 * Parses a resolved CSS colour: hex, rgb(), hsl(), color-mix(in srgb, ...), white, black, transparent.
 * @param {string} input
 * @returns {Rgba}
 */
export function parseColor(input) {
  const s = input.trim().toLowerCase();
  const named = NAMED[s];
  if (named) return { ...named };
  const hex = /^#([0-9a-f]{3,8})$/.exec(s)?.[1];
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const full = hex.length < 5 ? [...hex].map((c) => c + c).join('') : hex;
    const v = (/** @type {number} */ i) => Number.parseInt(full.slice(i, i + 2), 16);
    return { r: v(0), g: v(2), b: v(4), a: full.length === 8 ? v(6) / 255 : 1 };
  }
  const fn = /^([a-z-]+)\((.*)\)$/.exec(s);
  if (fn?.[1] === 'color-mix') return colorMix(fn[2] ?? '');
  if (fn && /^(rgba?|hsla?)$/.test(fn[1] ?? '')) {
    const [main = '', alpha] = (fn[2] ?? '').split('/');
    const parts = main.split(/[\s,]+/).filter(Boolean);
    const a = alpha !== undefined ? num(alpha, 1) : parts[3] !== undefined ? num(parts[3], 1) : 1;
    if (parts.length < 3) throw new Error(`cannot read colour "${input}"`);
    const [p0 = '', p1 = '', p2 = ''] = parts;
    if (fn[1]?.startsWith('rgb')) return { r: num(p0, 255), g: num(p1, 255), b: num(p2, 255), a };
    const [r, g, b] = hslToRgb(Number.parseFloat(p0), num(p1, 1), num(p2, 1));
    return { r, g, b, a };
  }
  throw new Error(`cannot read colour "${input}" (supported: hex, rgb, hsl, color-mix in srgb, white, black)`);
}

/**
 * color-mix(in srgb, A [p%], B [q%]), mixed with premultiplied alpha as CSS Color 5 describes.
 * @param {string} args
 * @returns {Rgba}
 */
function colorMix(args) {
  const [space = '', x = '', y = ''] = topLevelSplit(args);
  if (space.replace(/\s+/g, ' ') !== 'in srgb')
    throw new Error(`color-mix: only "in srgb" is supported, not "${space}"`);
  const split = (/** @type {string} */ part) => {
    const m = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(part.trim());
    return { c: parseColor(m?.[1] ?? part), p: m?.[2] === undefined ? undefined : Number(m[2]) / 100 };
  };
  const a = split(x);
  const b = split(y);
  const pa = a.p ?? (b.p === undefined ? 0.5 : 1 - b.p);
  const pb = b.p ?? 1 - pa;
  const sum = pa + pb;
  const wa = pa / sum;
  const wb = pb / sum;
  const alpha = a.c.a * wa + b.c.a * wb;
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const ch = (/** @type {'r' | 'g' | 'b'} */ k) => (a.c[k] * a.c.a * wa + b.c[k] * b.c.a * wb) / alpha;
  return { r: ch('r'), g: ch('g'), b: ch('b'), a: alpha * Math.min(1, sum) };
}

/**
 * Paints `top` over an opaque `under`.
 * @param {Rgba} top
 * @param {Rgba} under
 * @returns {Rgba}
 */
export function composite(top, under) {
  const mix = (/** @type {'r' | 'g' | 'b'} */ k) => top[k] * top.a + under[k] * (1 - top.a);
  return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
}

/**
 * WCAG 2.x relative luminance.
 * @param {Rgba} c
 */
export function luminance(c) {
  const lin = (/** @type {number} */ v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/**
 * WCAG 2.x contrast ratio of two opaque colours, 1 to 21.
 * @param {Rgba} a
 * @param {Rgba} b
 */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/**
 * A token (`--name`) or any CSS colour, resolved against the theme's tokens.
 * @param {string} value
 * @param {Map<string, string>} vars
 */
export function colorOf(value, vars) {
  return parseColor(resolveVars(value.startsWith('--') ? `var(${value})` : value, vars));
}

/**
 * Checks every pair in every theme it applies to. Grounds with transparency are painted over `over` first.
 * @param {import('./config.mjs').ContrastConfig} config
 * @param {string} [root] folder the css paths are relative to
 * @returns {{ results: Result[], failures: Result[] }}
 */
export function checkContrast(config, root = '.') {
  const blocks = config.css.flatMap((f) => cssBlocks(readCss(resolve(root, f))));
  const themes = config.themes?.length ? config.themes : [{ name: 'default' }];
  /** @type {Result[]} */
  const results = [];
  for (const theme of themes) {
    const vars = themeTokens(blocks, theme, config.base);
    for (const pair of config.pairs) {
      if (pair.themes && !pair.themes.includes(theme.name)) continue;
      const min = pair.min ?? 4.5;
      for (const ground of pair.on) {
        const where = `${theme.name}: ${pair.text} on ${ground}`;
        try {
          let bg = colorOf(ground, vars);
          if (bg.a < 1) {
            if (!pair.over) throw new Error('the ground is see-through; name what is under it with "over"');
            bg = composite(bg, colorOf(pair.over, vars));
          }
          const fg = composite(colorOf(pair.text, vars), bg);
          const ratio = contrastRatio(fg, bg);
          results.push({
            theme: theme.name,
            text: pair.text,
            on: ground,
            ratio,
            min,
            ...(pair.what ? { what: pair.what } : {}),
          });
        } catch (e) {
          throw new Error(`${where}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  }
  return { results, failures: results.filter((r) => r.ratio < r.min) };
}

/** @param {Result} r */
const line = (r) =>
  `  ${r.ratio < r.min ? 'FAIL' : 'ok  '} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min})  ${r.theme}: ${r.text} on ${r.on}` +
  (r.what ? `  [${r.what}]` : '');

function main() {
  const argv = process.argv.slice(2);
  const loaded = loadConfig(argv);
  if (!loaded?.config.contrast) {
    console.log('contrast: no ui-check.json with a "contrast" section; nothing to check');
    return;
  }
  const { results, failures } = checkContrast(loaded.config.contrast);
  console.log(`contrast: ${results.length} pairs checked, ${failures.length} under the minimum`);
  for (const r of argv.includes('--list') ? results : failures) console.log(line(r));
  if (failures.length) {
    console.error('contrast: darken the text token or lighten the ground until every pair passes.');
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main();
  } catch (e) {
    console.error(`contrast: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
