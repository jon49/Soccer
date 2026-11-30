/// <reference lib="webworker" />
// The service worker (@jon49/sw/app-worker.js, shared with ../weight):
//
// 1. Keeps the app's files, so it opens offline. The build (vite.config.ts)
//    fills in __FILES__, every file it emits, and __VERSION__, a hash of them.
// 2. Answers a move to any page of the app (/web/teams, /web/match?...) with
//    the app shell, /web/index.html, which renders the page itself.
//
// The page syncs and calls the server itself (data/sync.ts).
//
// In development (npm start) the build fills in nothing: Vite serves every
// file and page, and the worker does nothing.
import { startAppWorker } from "@jon49/sw/app-worker.js";

declare const __FILES__: string[];
declare const __VERSION__: string;

startAppWorker({
  name: "soccer",
  files: typeof __FILES__ === "undefined" ? null : __FILES__,
  version: typeof __VERSION__ === "undefined" ? null : __VERSION__,
});
