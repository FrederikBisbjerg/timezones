// @ts-check
// Colour contrast of the design tokens in index.html, light and dark (WCAG 2.2 AA).
// Text needs 4.5:1, icons 3:1. Every colour pair the page draws is listed in PAIRS;
// a new colour pair on the page gets a line here. Tap sizes need a browser and are
// checked by hand (see CLAUDE.md, "Design rules").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

/**
 * Reads the custom properties of one CSS block.
 * @param {string} block
 * @returns {Record<string, string>}
 */
function tokens(block) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of block.matchAll(/--([a-z-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const lightBlock = html.match(/:root\s*{([^}]*)}/);
const darkBlock = html.match(/@media \(prefers-color-scheme: dark\)\s*{\s*:root\s*{([^}]*)}/);
assert.ok(lightBlock && darkBlock, "index.html must hold a light and a dark token block");
const LIGHT = tokens(lightBlock[1]);
const DARK = { ...LIGHT, ...tokens(darkBlock[1]) };

/**
 * Relative luminance of a #rrggbb colour (WCAG 2.2).
 * @param {string} hex
 */
function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `not a #rrggbb colour: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Contrast ratio of two #rrggbb colours.
 * @param {string} a
 * @param {string} b
 */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE = "#ffffff";
const TEXT = 4.5, ICON = 3;

/** @type {Array<[string, string, string, number]>} foreground, background, where, minimum */
const PAIRS = [
  ["text", "bg", "title, sheet heading", TEXT],
  ["text", "card", "city names, times, date, sheet rows", TEXT],
  ["text", "anchor", "selected city name", TEXT],
  ["text", "field", "day steps, swipe arrows", TEXT],
  ["muted", "card", "offsets, dates, scale, caption, hint", TEXT],
  ["muted", "anchor", "selected row offset and date", TEXT],
  ["muted", "bg", "foot line, sheet labels", TEXT],
  ["accent", "card", "Add link, selected time field", TEXT],
  ["accent", "bg", "12/24 link", TEXT],
  ["orange", "card", "day offset (+1d)", TEXT],
  ["green", "field", "Live", TEXT],
  ["sun", "card", "sun icon", ICON],
  ["sun", "anchor", "sun icon, selected row", ICON],
  ["dusk", "card", "horizon icon", ICON],
  ["dusk", "anchor", "horizon icon, selected row", ICON],
  ["night", "card", "moon icon", ICON],
  ["night", "anchor", "moon icon, selected row", ICON],
];
/** White text on a filled token. @type {Array<[string, string]>} */
const ON_FILL = [
  ["accent-fill", "Now, Share, plus"],
  ["red", "Delete"],
];

for (const [scheme, t] of /** @type {const} */ ([["light", LIGHT], ["dark", DARK]])) {
  test(`${scheme}: every text and icon pair passes WCAG AA`, () => {
    for (const [fg, bg, where, min] of PAIRS) {
      assert.ok(t[fg] && t[bg], `${scheme}: token --${fg} or --${bg} is missing`);
      const r = contrast(t[fg], t[bg]);
      assert.ok(r >= min, `${scheme}: --${fg} on --${bg} (${where}) is ${r.toFixed(2)}:1, needs ${min}:1`);
    }
    for (const [fill, where] of ON_FILL) {
      assert.ok(t[fill], `${scheme}: token --${fill} is missing`);
      const r = contrast(WHITE, t[fill]);
      assert.ok(r >= TEXT, `${scheme}: white on --${fill} (${where}) is ${r.toFixed(2)}:1, needs ${TEXT}:1`);
    }
  });
}

test("contrast() matches known WCAG values", () => {
  assert.equal(contrast("#000000", "#ffffff").toFixed(2), "21.00");
  assert.equal(contrast("#007aff", "#ffffff").toFixed(2), "4.02");
});
