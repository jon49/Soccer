# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm start` — Vite dev server on :8009, proxying `/api/*` to a local ImageBase server on :4000 (`SOCCER_API` to change it).
- `npm run server` — production build into `./server/public`, served by `vite preview`.
- `npm run start:full` — runs `start`, `server`, and soccer's own ImageBase backend (`make -C ../ImageBase dev DATA=data/soccer`, :4000) concurrently.
- `./server/start.sh [--rebuild]` — production-shaped local harness: builds into `./server/public`, starts the ImageBase server on :4000, and runs a tiny Node static + reverse proxy on :8009.
- `npm run build` — production build into `./deploy`.
- `npm run check` — `tsc --noEmit` typecheck of `src/`, then of `e2e/` (its own `e2e/tsconfig.json`).
- `npm test` — runs every `src/**/*.test.ts` via `tsx --test`. Single test: `tsx --test src/web/pages/match/state-logic.test.ts`.
- `npm run fmt` / `fmt:check` — format with oxfmt.
- `npm run e2e` — Playwright end-to-end tests (`e2e/*.spec.ts`) against the real app in Chromium. Starts its own throwaway ImageBase server on :4010 (`e2e/backend.sh`: builds `../ImageBase`, which must be on a branch with the features under test, and runs it on an empty data dir, `e2e/.depot`, database `e2e/.depot/imagebase.db`) and Vite on :8010, so it can run beside `npm start`. Needs `sqlite3` and what `../ImageBase` builds with (Goose, gcc, the SQLite dev library). Single test: `npx playwright test -g "removing a coach"`. Each test registers fresh users through the API and marks them verified in SQL; the `Coach` fixture in `e2e/fixtures.ts` is one logged-in device, with background auto-sync off (call `coach.sync()`). `coach.tap(action, ...)` taps and waits for that page action to finish (`app:done`). `MatchPage` in `e2e/match-page.ts` drives the match play view by tapping like a coach does (`lineup`, `start`, `goal`, `queue` + `swapAll` / `swapOne`, `move`, `toBench`, `end`); `setTeamStat` flips basketball mode or the Goal stat.

- `tasks/check-contrast.sh [shots-dir]` — `e2e/contrast.spec.ts`: every page, light and dark, must meet WCAG AAA contrast (text 7:1, large text 4.5:1, field edges 3:1); with a directory, also saves grayscale screenshots. The app must also read with a phone's grayscale filter on, so states differ by lightness, fill or border, not hue alone. Colors go through the tokens at the top of `src/web/css/app.css`.

- `npm run build:native` / `install:native` / `test:native` — the native desktop and Android client in `native/`, written in V (`make -C native android` for the APK). See `native/README.md`.
- `tasks/measure-startup.sh` / `tasks/measure-speed.sh` — time the web and native apps on the connected phone: startup, and taps during a match and moving between pages (`e2e/phone/speed.perf.ts`, Playwright driving the phone's Chrome against a production build on a localhost site of its own, the real site only read). Results and what they mean: `docs/startup-and-size.html`.
- `tasks/bench-compare.sh [REF ...]` — compares production builds of git refs (default `master tsx-context .`, `.` being the working tree) in headless desktop Chromium: CPU of 50 page changes and 6 match rounds, heap and DOM nodes, a heap snapshot of the play view, the JS a visit loads, all JS gzip and src/web's size (`tasks/bench/*.mjs`). Both run orders. Results in `/tmp/soccer-bench/bench.txt`. `--parity OLD NEW` instead diffs every page's text and elements between two refs. `PROFILE=path node tasks/bench/bench.mjs URL` saves CPU profiles of the match rounds (use an unminified build, `vite build --minify false`); `tasks/bench/prof.mjs` sums them by function and `where.mjs` by kind of work (IndexedDB, drawing, the DOM, timers, Playwright's own share), either comparing two sets.
- `tasks/*.sh` — one script per command the user runs by hand (setup, building and installing the APK, the emulator, phone logs, tests). When telling the user to run a command they will want again, add or update a script here.

The `/api` path is owned by the ImageBase server (separate repo at `../ImageBase`, a Goose program). One ImageBase server serves one app, so soccer runs its own: :4000 with data in `../ImageBase/data/soccer` locally (weight's is :4001), and its own process and data dir in production. The Vite dev server and NGINX in production both forward `/api/*` there.

## Architecture

This is an **offline-first PWA** whose pages render **in the browser**, from IndexedDB. There is no web server for the app: ImageBase is only a sync target.

### The app shell and its pages

The app layer is shared with ../weight: the page side in `../jon49-web` (`@jon49/web/app/*.js`, including `auth.js` and `sync-queue.js`, and `auth-page.js`), the service worker and the build in `../jon49-sw` (`@jon49/sw/app-worker.js`, `vite.js`). Change it there, for both apps.

- `src/web/index.html` is the app shell: the header, `<main id=main data-root>`, the toasts, and `src/web/app/main.ts`. Every page of the app (`/web/teams`, `/web/match?teamId=1&gameId=2`, ...) is this one document: the service worker, the Vite dev server (`vite.config.ts`) and NGINX all answer them with the shell.
- `src/web/app/main.ts` holds the route table, each path to a page module, and starts `@jon49/web/app/router.js`, which loads a module with `import()` the first time it's opened, renders it into `<main>` and draws the header (`app/layout.ts`). Links to app pages, back/forward and `navigate()` render in place with `history.pushState`; `refresh()` draws the current page again (after a sync brings new data). `refresh()` runs after the action in progress, so an action mustn't wait for it.
- A page module (`src/web/pages/*.page.ts`) exports `default { render({ query, url }), actions }` (`app/page.ts`). `render` returns `{ title, main, nav?, bare? }`; `bare` drops the header (the match play view).
- HTML is written as `` html`...` `` templates with html-template-tag's rules (`import { html } from "compiler/runtime.js"`): `${x}` is escaped, `$${x}` goes in as it is, and an array is joined. A view returns a **string**, so a nested view goes in with `$${view()}` (in `${}` its markup would be escaped), and anything left out is `""`: `when(b, s)` (`data/utils.ts`) returns `""`, and `$${cond ? html`...` : ""}`, never `null`, `false` or `undefined`, which would print as text. A template holds no promises, generators or functions: a page reads its data first (`setupGuide(team)`, `state.playData()`, `await`ing a table), then draws it with plain functions.
- `compiler/` (from `../timer/src/html-tag-compiled/compiler`; the only change is the Vite plugin's `tsconfig` option) compiles every `` html`...` `` template away before Vite strips the types: each becomes a plain template literal, and TypeScript's checker says what each value needs (`$esc(x)` for a string, nothing for a number or a safe literal, `.join("")` for an array). It takes the whitespace out between the tags, the way JSX does, so a page doesn't make a text node for each indent: a run with a line break goes away between two tags, a tag and a `${}`, or a `${}` and the template's start or end; next to text it becomes one space. It sees only the literal parts, so a space that has to show next to a `${}` stays on the same line as it (`</strong> ${name}`); and it doesn't know `<pre>`, `<textarea>`, `<script>`, `<style>` or comments. oxfmt leaves the templates as written (`embeddedLanguageFormatting: "off"` in `.oxfmtrc.json`) and leaves `compiler/` alone, so it stays `cmp`-able with timer's. `npm run show FILE` prints what a file becomes (a path, or a name under `src/`: `npm run show match.page.ts`).
- Ids are camelCase (`scheduleShare`, `playerStatus${id}`), and only where something uses them: `replace()` (and the focus it keeps), `fill`/`append`/`remove`, `label for`, `aria-*`, CSS, a script or a test.
- **Actions** (`@jon49/web/app/action.js`, after `~/r/timer/src/_action`): the markup names them, `_click=swap`, `_change=editTeam`, `_submit="addPlayer reset"`, `_load=gameTimer`. The dispatcher looks the name up on the element's `app`, then the nearest `[data-root]`'s (the router puts the page's `actions` on `<main>`), then `globalActions` (`window.app`; the global actions in `app/main.ts`: `confirm`, `reset`, `theme`, `syncNow`, `redirect`). An action gets `{ ev, el, form, submitter, query, data }`: `query` is the page's URL params plus the `data-*` of the element and its form (strings, for the validators in `data/validators.ts`), `data` is the form's fields. Actions run **one at a time, in order** (so a record read and saved by one isn't read by the next mid-way); `immediate()` ones (like `confirm`) run as the event fires and can stop it. A returned string or list is toasted; a rejected string or list (what the validators reject with) is toasted too. Each finished action fires `app:done` on `document` (the e2e tests wait on it). `_load` actions return `{ disconnectedCallback }` to clean up when their element leaves the page.
- **No diffing.** An action changes the page itself, with `@jon49/web/app/dom.js`: `replace(...views)` swaps in each top-level element by its id (keeping focus on a replaced element with the same id), `append`/`prepend`/`before`/`after`, `fill(id, view)` for an element's content, `remove(...ids)`, `toast(...)`. Re-rendering a region that holds the input being typed in would lose it, so don't.
- Pages import what they need directly (`data/*`, `app/*`, `pages/_help-views.ts`, `pages/_shared-views.ts`). Imports use `.js` extensions; Vite resolves them to the `.ts` files.

### The service worker

`src/web/sw.ts` (`@jon49/sw/app-worker.js`) does only two things: keeps the build's files in a cache (the build fills in `__FILES__` and `__VERSION__`) and answers navigations under `/web/` with the shell. It doesn't sync or touch IndexedDB; the page does. In development (`npm start`) it's registered as a module worker from `/web/sw.ts` and does nothing.

The production build (`vite build`, `vite.config.ts`, `@jon49/sw/vite.js`) writes the HTML pages, hashed modules and CSS under `/web/assets/`, copies `src/web/images` unhashed (made by `tasks/make-icons.sh`; the manifest names its icons) except what the app shell links, which gets hashed copies (`apple-touch-icon.png`, `manifest.json`; `soccer.ico` is linked with `vite-ignore` since the manifest names it too), then builds `/web/sw.js` as a **classic** script with the list of every file. It must stay classic: browsers that installed an earlier version registered it as one.

The auth pages (`/login`, `/register`, `/forgot-password`, `/reset-password`) and `/` are plain HTML pages of their own, outside the worker's scope; `src/js/app.js` (`@jon49/web/auth-page.js`) is their script, and writes the login tokens into the same IndexedDB.

### Data layer & sync

- All app data lives in **IndexedDB via `idb-keyval`**. `src/web/data/db.ts` wraps `set`/`update` so that anything with a `_rev` field is added to the `"updated"` set on write (and, in a page, fires `db:changed`); `setAll` writes several records and queues them in one transaction (a match tap's saves go through `matchSave`).
- **Every read and write goes through `db.ts`** (`get`, `getMany`, `keys`, `entries`; `set`, `setAll`, `update`, `setMany`, `delMany`, `transaction`, `clear`), never `idb-keyval` directly: `db.ts` keeps the records (array keys) a page has read or written in memory, so reads after the first don't go to IndexedDB, and a write around it would leave that copy stale. Only one tab is expected; another tab's writes aren't seen.
- `src/web/data/sync.ts` is the bidirectional sync against ImageBase at `/api/data`, run in the page. It posts updated keys, receives server changes, writes them back, updates `lastSyncedId`, and clears `"updated"`. Auth tokens (1h TTL) are auto-refreshed once on 401 via `/api/auth/v1/refresh` (`@jon49/web/app/auth.js` `authFetch`).
- **One sync or server call at a time.** The sync, deleting the account or the device's data, and the other calls to the server (`data/share-api.ts`, `data/repo-schedule.ts`) go through `afterSync` (`@jon49/web/app/sync-queue.js`), so the sync button can't start a sync over auto-sync's, and a sync can't write its data back after the device was cleared. The queue lives in the page, which the app's links don't load again; a sync cut off by a reload or a closed tab is sent again by the next one.
- `src/web/app/sync.ts` syncs once per browser session and a moment after each `db:changed` (debounced, `@jon49/web/app/auto-sync.js`), and keeps the header's sync count. When a sync brings new data it redraws the page. It is suppressed during a match when Settings' `disableAutoSyncDuringGame` is set. Errors are swallowed silently; the sync button reports them.
- **Anything saved with `_rev` syncs to the backend.** Calling `set`/`update` with `sync: false` (or on a value with no `_rev`) keeps it local-only — used for auth tokens, settings, the `updated` set itself, and ephemeral `loggedIn` flag.

### Match state machine

`src/web/pages/match/state-logic.ts` is the pure state-machine for in-game player status (`inPlay`/`onDeck`/`out`/`notPlaying`) and time tracking. **Player state transitions and time arithmetic must go through the calculator classes (`GameTimeCalculator`, `PlayerGameTimeCalculator`)** to keep `gameTime[]` invariants intact (open-ended intervals have `start` only, closed have both). The unit tests in `state-logic.test.ts` are the contract — extend them when adding transitions.

### Native client

`native/` is a second client, written in V on gg/sokol (the same stack as `../weight/desktop`). It syncs with the same ImageBase endpoint and stores records under the same keys and shapes, so changes to a record's shape, its key, or the sync protocol must be made in both clients. `native/core/` ports the TypeScript logic file by file (each file names what it ports); `native/core/match.v` mirrors `state-logic.ts` and its tests.

### Code conventions

- 2-space indent, TypeScript strict mode including `noUnusedLocals` / `noUnusedParameters` / `noImplicitReturns`.
- ES2022 modules, NodeNext resolution — **imports must use `.js` extensions** even for `.ts` source files.
- `oxfmt` for formatting (`npm run fmt`).
