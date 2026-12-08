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
- `npm run e2e` — Playwright end-to-end tests (`e2e/*.spec.ts`) against the real app in Chromium. Starts its own throwaway ImageBase server on :4010 (`e2e/backend.sh`: builds `../ImageBase`, which must be on a branch with the features under test, and runs it on an empty data dir, `e2e/.depot`, database `e2e/.depot/imagebase.db`) and Vite on :8010, so it can run beside `npm start`. Needs `sqlite3` and what `../ImageBase` builds with (Goose, gcc, the SQLite dev library). Single test: `npx playwright test -g "removing a coach"`. Each test registers fresh users through the API and marks them verified in SQL; the `Coach` fixture in `e2e/fixtures.ts` is one logged-in device, with background auto-sync off (call `coach.sync()`). `coach.tap(action, ...)` taps and waits for that page handler to finish (`app:done`). `MatchPage` in `e2e/match-page.ts` drives the match play view by tapping like a coach does (`lineup`, `start`, `goal`, `queue` + `swapAll` / `swapOne`, `move`, `toBench`, `end`); `setTeamStat` flips basketball mode or the Goal stat.

- `tasks/check-contrast.sh [shots-dir]` — `e2e/contrast.spec.ts`: every page, light and dark, must meet WCAG AAA contrast (text 7:1, large text 4.5:1, field edges 3:1); with a directory, also saves grayscale screenshots. The app must also read with a phone's grayscale filter on, so states differ by lightness, fill or border, not hue alone. Colors go through the tokens at the top of `src/web/css/app.css`.

- `npm run build:native` / `install:native` / `test:native` — the native desktop and Android client in `native/`, written in V (`make -C native android` for the APK). See `native/README.md`.
- `tasks/measure-startup.sh` / `tasks/measure-speed.sh` — time the web and native apps on the connected phone: startup, and taps during a match and moving between pages (`e2e/phone/speed.perf.ts`, Playwright driving the phone's Chrome against a production build on a localhost site of its own, the real site only read). Results and what they mean: `docs/startup-and-size.html`.
- `tasks/*.sh` — one script per command the user runs by hand (setup, building and installing the APK, the emulator, phone logs, tests). When telling the user to run a command they will want again, add or update a script here.

The `/api` path is owned by the ImageBase server (separate repo at `../ImageBase`, a Goose program). One ImageBase server serves one app, so soccer runs its own: :4000 with data in `../ImageBase/data/soccer` locally (weight's is :4001), and its own process and data dir in production. The Vite dev server and NGINX in production both forward `/api/*` there.

## Architecture

This is an **offline-first PWA** whose pages render **in the browser**, from IndexedDB. There is no web server for the app: ImageBase is only a sync target.

### The app shell and its pages

The app layer is shared with ../weight: the page side in `../jon49-web` (`@jon49/web/app/*.js`: soccer uses `auth.js`, `sync-queue.js`, `auto-sync.js`, `update.js`, and `auth-page.js`), the service worker and the build in `../jon49-sw` (`@jon49/sw/app-worker.js`, `vite.js`). Change those there, for both apps. Soccer's pages are its own: `.tsx` function components, and the router, runtime and header that go with them, in `src/web/app/`. It doesn't use `@jon49/web`'s `router.js`, `action.js` or `dom.js`: their document listeners would run `_click` handlers a second time.

- `src/web/index.html` is the app shell: the header, `<main id=main data-root>`, the toasts, and `src/web/app/main.ts`. Every page of the app (`/web/teams`, `/web/match?teamId=1&gameId=2`, ...) is this one document: the service worker, the Vite dev server (`vite.config.ts`) and NGINX all answer them with the shell.
- `src/web/app/main.ts` holds the route table, each path to a page module (a loader gets the URL, so `/web/match?handler=play` and `/web/positions?handler=showTemplates` are modules of their own), and starts `app/router.ts` (after `@jon49/web/app/router.js`), which loads a module with `import()` the first time it's opened, makes its page, renders it into `<main>` and draws the header (`app/layout.tsx`, a component too). Links to app pages, back/forward and `navigate()` render in place with `history.pushState`; `refresh()` draws the current page again (after a sync brings new data), or just what changed if the page's view handed the router a `refresh` that says it did (the play view, through `props.page.refresh`). `refresh()` runs after the handler in progress, so a handler mustn't wait for it.
- A page module (`src/web/pages/*.page.tsx`) default-exports `definePage({ load, title, nav, bare, view })` (`app/page.ts`): `async load({ query, url })` reads what it shows from IndexedDB (validating the query) and returns its props; `title(props)` and `nav(props)` read them; `bare` drops the header (the match play view); `view` is the page's component, given those props and `page`, its link to the router.
- **Components** (`compiler/`, copied from `../timer/src/tsx-context`; see `compiler/README.md`). A component is a function at the top of a file whose last statement returns JSX: `function Teams(props: Props, { update, onMount, onDestroy }: Life)`. Its `let`s are its state, its inner functions its handlers. The Vite plugin compiles each `.tsx` file before Vite strips its types: the component's functions, and the code in its markup, are lifted out to module level as plain functions that take the instance's context first, `function name($, ...args)`, and the variables they read become fields of `$`, one plain object per instance (its context). A call `save(x)` becomes `save($, x)`; a function passed on as a value becomes a closure, `(...$a) => save($, ...$a)`, made only there. The markup becomes a `<template>` cloned per instance, and a spec of bindings (attributes, properties, text, `{cond && <X/>}`, `{list.map(x => <li key=...>)}`, child components) that `update()` writes into the DOM, each finding its node by its path from the component's root; what can't change is written once. `npm run check` typechecks the markup against `compiler/jsx.d.ts`. `node compiler/print.js file.tsx` prints what a file compiles to. The rules that bite:
  - JSX goes only in what a component returns. Its inner functions can't use `arguments` (the context would be first), and `$` is the compiler's. `onMount(fn)` and `onDestroy(fn)` are statements of their own at the top. An inner function with a module name's name (an import) is renamed `name$1` (app:done reports `name`); better to keep them apart (`import * as account`, `swapAll as swapPlayers`).
  - A list item can't hold another list, a `ref`, or a handler that uses the item. A nested list goes in a child component (`FieldRow`, `PositionNames`, the stats `Row`). A handler in a list item reads what it needs from `element.dataset` or the form.
  - A block (`&&`, `? :`, a list item) holds one element or one component; a component's root is one element, unless it's a page (a `<>fragment</>` fills `<main>`).
  - Markup between a component's tags stays the page's: `<Help>...</Help>` (`pages/_help.tsx`, each page's "How this page works") shows it at its `{props.children}`, and the page's bindings and handlers in it update with the page. A component that takes content types it `children?: JSX.Children`; `{props.children}` goes in once, outside any block, and the content can't hold a `ref`. A component with content can't go in a list item.
  - Props are read once. To draw a child again, give it a new `key` (a list of one, or a key made of its content, as the play view's field rows), or have it hand the parent what it can do (`<SetupGuide bind={(x) => (guide = x)}>`, then `guide?.refresh(team)`).
  - Code outside the component (a script, `game-timer.js`) mustn't add, remove or move nodes beside or above ones the component binds: an update follows each binding's path, child by child, from the root. Writing an element's own text or attributes is fine.
  - JSX drops whitespace that holds a line break, so `text\n<strong>` loses its space: keep the space and the tag on one line, or write `{" "}`.
  - `value=` and `checked=` set the attribute (the default) and the property, so `input[value=Ann]` finds the field and `form.reset()` goes back to it; the other properties (`hidden`, `disabled`, ...) are set as properties only.
- **Handlers.** `onclick={addTeam}` compiles to `_click="addTeam"`, and code written in place to a function the compiler names (`click0`); one listener per event type on `document` (capture phase) finds the nearest `[data-root]` whose context's `$on` table has that name and calls `addTeam($, event, element)`, with `element` the one with the handler. Handlers are async and run **one at a time, in order** (so a record read and saved by one isn't read by the next mid-way); the component updates after its handler finishes. A returned string or list is toasted; a rejected string or list (what the validators in `data/validators.ts` reject with) is toasted too. Each finished handler fires `app:done` on `document` with `{ action: name }`; the e2e tests wait on it, so keep a handler's name when the tests tap it. A submit never loads a page and a link with a handler doesn't follow its href. Handlers validate their input with the same validators as before: `formData(form)` (`app/form.ts`) gives the form's fields as strings. `confirmed(event, element)` asks the button's `data-confirm`. Code that decides what a tap does runs a handler with `run($, name, fn, ...args)`, which calls `fn(...args)` (`match-select.js`, given the play view's root and functions). Anything else (a timer) changes the component's variables, then calls `update()`.
- `onMount(fn)` / `onDestroy(fn)` run when a component is put on the page and taken off. The match's clocks are `[data-timer]` elements that `syncTimers(root)` (`match/game-timer.js`) starts, and updates after the play view's `reload()` draws a tap's change.
- Pages import what they need directly (`data/*`, `app/*`, `pages/_help.tsx`, `pages/_shared-views.ts`). Imports use `.js` extensions; Vite resolves them to the `.ts`/`.tsx` files.

### The service worker

`src/web/sw.ts` (`@jon49/sw/app-worker.js`) does only two things: keeps the build's files in a cache (the build fills in `__FILES__` and `__VERSION__`) and answers navigations under `/web/` with the shell. It doesn't sync or touch IndexedDB; the page does. In development (`npm start`) it's registered as a module worker from `/web/sw.ts` and does nothing.

The production build (`vite build`, `vite.config.ts`, `@jon49/sw/vite.js`) writes the HTML pages, hashed modules and CSS under `/web/assets/`, copies `src/web/images` unhashed (made by `tasks/make-icons.sh`; the manifest names its icons) except what the app shell links, which gets hashed copies (`apple-touch-icon.png`, `manifest.json`; `soccer.ico` is linked with `vite-ignore` since the manifest names it too), then builds `/web/sw.js` as a **classic** script with the list of every file. It must stay classic: browsers that installed an earlier version registered it as one.

The auth pages (`/login`, `/register`, `/forgot-password`, `/reset-password`) and `/` are plain HTML pages of their own, outside the worker's scope; `src/js/app.js` (`@jon49/web/auth-page.js`) is their script, and writes the login tokens into the same IndexedDB.

### Data layer & sync

- All app data lives in **IndexedDB via `idb-keyval`**. `src/web/data/db.ts` wraps `set`/`update` so that anything with a `_rev` field is added to the `"updated"` set on write (and, in a page, fires `db:changed`).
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
