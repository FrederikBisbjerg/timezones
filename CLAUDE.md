# TimeZones (web app)

A small installable web app (PWA) that compares time zones and converts a time between them.
Live at https://frederikbisbjerg.github.io/timezones/ (GitHub Pages). The iOS app was cancelled on 11 Dec 2026; this web app replaces it.
Plain HTML, CSS and JavaScript: no build step, no dependencies.

## Files

| File | What it is |
|---|---|
| `index.html` | Page, styles (colour tokens at the top) and the Add sheet |
| `app.js` | Time maths (top), catalogue and search, state, rendering, events, worker registration (end) |
| `data.js` | Master table of zones, cities and countries (names and IANA zone IDs only; offsets come from the browser) |
| `sw.js` | Service worker: keeps the installed app working offline |
| `manifest.webmanifest`, `icons/` | Install name and icons |

## Rules

- `sw.js` is never empty. Its fetch handler is network-first: online users always get the newest files, offline users get the saved copy.
- A new site file goes into `FILES` in `sw.js`, and `VERSION` goes up by one. Change `VERSION` only when `FILES` changes.
- Time offsets always come from `Intl.DateTimeFormat`; never type an offset into `data.js` or the code.
- Dynamic text goes through `esc()` in `app.js` before it reaches `innerHTML`.
- The repo is public: no private path, private repo name, Apple team or bundle ID, or personal detail in files, commit messages or pull request text.

## Deploy

A push to `main` publishes the site in about one minute (GitHub Pages builds from `main`, root folder; `.nojekyll` skips Jekyll).
Work on a branch in a git worktree and open a pull request; never commit straight to `main`.
After a deploy, check the live files with a cache-busting query: the host caches for 10 minutes.

## Commands

- Local preview: `python3 -m http.server 8765` in the repo root, then open http://localhost:8765/ (the worker needs http, not `file://`).
- Offline check: load the page, switch the browser offline (DevTools, Network, Offline), reload.

## Agreed exemptions from the coding standard

No TypeScript, Biome, `src/lib` skeleton or docs folder for this no-build app; this file is the only documentation.
New code files are plain JavaScript with JSDoc and `// @ts-check` until the standard's TypeScript rule for no-build apps is settled (correction run C12, 11 Dec 2026).
