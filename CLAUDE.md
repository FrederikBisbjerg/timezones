# TimeZones (web app)

A small installable web app (PWA) that compares time zones and converts a time between them.
Live at https://frederikbisbjerg.github.io/timezones/ (GitHub Pages). The iOS app was cancelled on 11 Dec 2026; this web app replaces it.
The retired iOS project is archived on GitHub (private, read-only); nothing here depends on it, and `data.js` is the only zone catalogue.
Plain HTML, CSS and JavaScript: no build step, no runtime dependencies. Node 24 runs the checks only.

## Files

| File | What it is |
|---|---|
| `index.html` | Page, styles (colour tokens at the top), the Add sheet, CSP and referrer tags |
| `time.js` | Time maths (helper table below); loaded before `app.js`, and by the Node tests |
| `app.js` | Icons, catalogue and search, state, rendering, events, worker registration (end) |
| `data.js` | Master table of zones, cities and countries, one entry per line (names and IANA zone IDs only) |
| `sw.js` | Service worker: keeps the installed app working offline |
| `manifest.webmanifest`, `icons/` | Install name and icons |
| `tests/` | `node --test` files, found by glob: `time.test.mjs` (edge cases, round trips), `site.test.mjs` (worker, files, zones, CSP, sizes), `search.test.mjs` (offset search, keywords), `band.test.mjs` (shared working hours) |
| `.github/workflows/check.yml` | `npm run check` on every push; deploy to Pages from `main` after the check passes |
| `ui-check.json`, `scripts/ui-check/` | Contrast pairs and tap-size states for `npm run ui` (central C7 check, copied whole from the project template; never edit the copy) |
| `scripts/hooks/pre-push` | Opt-in pre-push gate (`npm run hooks:install`) |
| `.claude/launch.json` | Local preview server for Claude Code (`timezones-web`, port 8765) |

## Helpers in time.js

Search here before writing a date or time helper.

| Function | Does |
|---|---|
| `partsIn(date, zone)` | Wall-clock parts of an instant in a zone |
| `offsetMinutes(date, zone)` | Minutes the zone is ahead of UTC at that instant |
| `wallToInstant(wall, zone)` / `instantToWall(date, zone)` | `"2026-11-11T16:07"` on a zone's clock to an instant and back; a skipped time moves forward, a repeated time takes its first occurrence |
| `dayOffset(date, zone, source)` | Calendar days between two zones at one instant |
| `hoursLabel`, `gmtLabel`, `differenceLabel` | `"1:30"`, `"GMT+5:45"`, `"3h ahead of Dubai"` |
| `timeText`, `dayText`, `deviceUses24h` | Clock and day text in the device locale, 12/24-hour aware |
| `dayPart(date, zone)` | `"work"`, `"edge"` or `"night"` for the sun and moon icons |
| `sharedWorkSteps(date, anchor, zones, step)` | Slider steps of a day (on `anchor`'s clock) at which every zone is in working hours |
| `stepRuns(steps, step)` | Those steps joined into `[start, end)` minute ranges, for the band under the slider (no caption line: owner's choice, 12 Dec 2026) |
| `offsetQuery(text)` | Minutes asked for by a search like `"gmt+5"` or `"utc-3:30"`; `null` for any other text |
| `isValidZone(zone)` | Whether the browser knows the zone ID |
| `pad`, `formatter` | Two-digit pad; cached `Intl.DateTimeFormat` |

## Rules

- `sw.js` is never empty. Its fetch handler is network-first: online users always get the newest files, offline users get the saved copy.
- A new site file goes into `FILES` in `sw.js`, and `VERSION` goes up by one. Change `VERSION` only when `FILES` changes. The site test fails if a served file is missing from `FILES`.
- Time offsets always come from `Intl.DateTimeFormat`; never type an offset into `data.js` or the code.
- Dynamic text goes through `esc()` in `app.js` before it reaches `innerHTML`.
- The CSP allows scripts from the site only: no inline `<script>`, no `onclick=`-style attributes, no `eval`. Use `addEventListener`.
  The tag is the central header set's output: `cspMetaTag(buildCsp({ 'style-src': ["'unsafe-inline'"] }))` from the project template's
  `src/lib/security-headers.ts`. A meta tag always enforces and cannot carry `frame-ancestors`; test any change in a browser.
- Code files: under 600 lines and 40 KB, no line over 200 characters (checked by the site test).
- Saved in `localStorage`: `timezones.places.v1` (the cities), `timezones.clock.v1` (12/24-hour choice), `timezones.hint.v1` (install hint closed).
- The repo is public: no private path, private repo name, Apple team or bundle ID, or personal detail in files, commit messages or pull request text.

## Design rules

- Colours come from the tokens in the two `:root` blocks of `index.html` (light, then dark). A new colour gets a token in both blocks.
- Text 4.5:1, icons 3:1, both schemes; controls 44x44 px. `npm run ui` checks both from `ui-check.json`; a new pair or state gets a line there.
- `--accent` is for text and rings; filled buttons with white text (Now, Share, plus) use `--accent-fill`.
- A small control keeps its look in a 44 px box: transparent border, `background-clip: padding-box`, negative margin; later rules set
  `background-color` (the shorthand resets the clip); `position: relative` where the box reaches over text. Swiped-row actions: check by hand.

## Deploy

- Work on a branch in a git worktree and open a pull request; never commit straight to `main`.
- A push to `main` runs `check.yml`: job `check`, then job `deploy` (publishes `index.html`, `manifest.webmanifest`, the root `*.js` files and `icons/`). About two minutes.
- Pages source is "GitHub Actions" (switched from "Deploy from a branch" on 11 Dec 2026). To reverse: `gh api -X PUT repos/FrederikBisbjerg/timezones/pages -f build_type=legacy -f "source[branch]=main" -f "source[path]=/"`, or Settings, Pages, Source.
- After a deploy, check the live files with a cache-busting query: the host caches for 10 minutes.

## Commands

- `npm run check`: all tests (Node built-in runner, no install needed), then `npm run ui`. Must pass before every push.
- `npm run ui`: contrast (`ui:contrast`, plain Node) and tap sizes (`ui:tap`, Chrome for Testing; skipped when `CI` is set). `--list` shows every pair or control.
- `npm run hooks:install`: once per clone, runs the check before each push.
- Local preview: `python3 -m http.server 8765` in the repo root (or `timezones-web` in `.claude/launch.json`), then open http://localhost:8765/
  (the worker needs http, not `file://`).
- Offline check: load the page, switch the browser offline (DevTools, Network, Offline), reload.

## Agreed exemptions from the coding standard

No TypeScript, Biome, `src/lib` skeleton or docs folder for this no-build app; this file is the only documentation.
New code files are plain JavaScript with JSDoc and `// @ts-check` until the standard's TypeScript rule for no-build apps is settled (correction run C12, 11 Dec 2026).
`time.js` is the shared-helper file in place of `src/lib/`.

## Decisions

This section is the decision record (no docs folder, see exemptions). Newest last.

- 11 Dec 2026: `sw.js` restored as network-first (not cache-first): online users always get the newest version.
- 11 Dec 2026: Pages source switched to "GitHub Actions" so the deploy runs only after `npm run check`; reversible (see Deploy).
- 11 Dec 2026: the deploy publishes the site files only, not the whole repo, so docs, tests and scripts stay off the live site.
- 11 Dec 2026: `time.js` keeps its helpers in a function scope and sets them on `globalThis`. Top-level declarations clashed
  with the older `app.js` a browser can still hold right after a deploy ("already declared"), which left the page blank.
- 11 Dec 2026: the CSP is the central header set's meta tag (correction run C3); `nosniff` and frame protection need real
  headers, which GitHub Pages does not send.
- 11 Dec 2026: the iOS project is retired and its GitHub repo archived; `data.js` is the master zone catalogue.
- 11 Dec 2026: tokens darkened to pass WCAG AA, 44 px targets with the look kept (TZ-UX-2, 4); a repair, not a restyle (`#007aff` to `#0062cc`).
- 11 Dec 2026: the Add sheet makes the page `inert` instead of trapping focus in code (TZ-UX-8); Safari before 15.5 keeps the old behaviour.
- 12 Dec 2026: the central check (C7, `npm run ui`) replaces `tests/tokens.test.mjs`. New test files are JavaScript with JSDoc and `// @ts-check` (C12 pending).
