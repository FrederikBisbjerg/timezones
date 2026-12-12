# scripts/ui-check: contrast and tap-size check

Central fix C7 of the 11 Dec 2026 audit (decision 0003). Two checks read one file, `ui-check.json`, at the repo root:

| Script | Checks | Needs | Runs |
|---|---|---|---|
| `contrast.mjs` | Every text/ground pair in every theme reaches its minimum (WCAG 2.x: 4.5:1 text, 3:1 large text and marks such as focus rings) | Node only | `npm run check` everywhere, CI included |
| `tap-size.mjs` | Every visible control is at least 44x44 CSS px at phone widths, in every state listed (dialogs open, sheets shown) | Chrome for Testing from the Playwright cache (`npx playwright install chromium`), or `CHROME_EXE` | `npm run check` locally and in the pre-push hook; skipped in CI (`CI` is set there) |

Without `ui-check.json` (or without its section) a script prints "nothing to check" and passes. `--list` prints every
pair or control, not only the failures. `--config <path>` reads another file. `tap-size.mjs --require-browser` fails
instead of skipping when no browser is found.

Plain JavaScript with JSDoc and `// @ts-check`, no dependencies, Node 22 or later: the same three files run in repos
with and without TypeScript. Copy the folder whole; do not edit a copy (fix it here, then copy again).

## ui-check.json

Example: `example.ui-check.json` beside this file.

```jsonc
{
  "contrast": {
    "css": ["styles.css"],                 // .css files, or files with <style> blocks (HTML, pages built in TS)
    "base": ":root",                       // selector that holds the tokens (default :root)
    "themes": [
      { "name": "light" },                  // base tokens only
      { "name": "dark", "media": "prefers-color-scheme: dark" }   // or "selector": "[data-theme=dark]"
    ],
    "pairs": [
      // text and grounds: a token (--name) or any colour; hex, rgb(), hsl(), color-mix(in srgb, ...) and var() work
      { "text": "--ink", "on": ["--bg", "--card"] },
      { "text": "--brand-ink", "on": ["rgba(255, 255, 255, .14)"], "over": "--brand" },  // see-through ground
      { "text": "--accent", "on": ["--card"], "min": 3, "themes": ["light"], "what": "focus ring" }
    ]
  },
  "tapSize": {
    "serve": ".",                          // folder to serve as it is published; or "url" (+ "start": "npm run dev")
    "widths": [360, 390],                  // CSS px (default 360 and 390); "height" defaults to 800
    "min": 44,                             // default 44
    "exempt": [".legal a"],                // selectors left out on purpose (inline links in text are left out anyway)
    "states": [
      { "name": "start" },
      { "name": "day sheet", "steps": [{ "click": ".cell" }] },
      { "name": "with data", "localStorage": { "app.v1": "{\"items\":[1]}" }, "path": "settings" },
      { "name": "closed again", "steps": [{ "click": ".cell" }, { "press": "Escape" }, { "wait": 500 }] }
    ]
  }
}
```

- Controls measured by default: links, buttons, inputs, selects, text areas, `summary`, labels that wrap a hidden or
  file input, and elements with a control role. `"targets"` replaces that list. When a modal dialog is open, only its
  contents are measured.
- Each state starts in a fresh browser context at each width: no storage carries over between states.
- A step is `{ "click": selector }` (first match, fails when none), `{ "press": "Escape" }` (also Enter, Tab, arrows),
  or `{ "wait": ms }`. Every step waits 350 ms unless it gives its own `wait`.

## Adding it to an app

1. Copy `scripts/ui-check/` from `FrederikBisbjerg/project-template` into the app's `scripts/ui-check/`.
2. Write `ui-check.json`: the pairs the app's stylesheet uses for text, and the states that show every control.
3. `package.json` scripts: `"ui:contrast": "node scripts/ui-check/contrast.mjs"`,
   `"ui:tap": "node scripts/ui-check/tap-size.mjs"`, `"ui": "npm run ui:contrast && npm run ui:tap"`, and append
   `&& npm run ui` to `check`.
4. With TypeScript: add `"allowJs": true` to `tsconfig.json` if `scripts/` is in `include` (files with `@ts-check` are
   then type-checked; other `.mjs` files are not). Biome formats them like any other file. No package to install.
5. Without dependencies or TypeScript: nothing more; CI runs the contrast half with plain Node.
6. Run `node scripts/ui-check/contrast.mjs --list` and `node scripts/ui-check/tap-size.mjs --list` once and keep the
   output as the proof in the pull request.
7. `CLAUDE.md`: one line under the rules (text pairs and control sizes are checked by `npm run ui`; `ui-check.json`
   lists them) and the `ui` command in the command table.
