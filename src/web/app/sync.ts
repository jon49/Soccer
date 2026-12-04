// Syncing (data/sync.ts):
//
// - The sync button in the header (layout.tsx) syncs now and says how it went.
// - Auto-sync (@jon49/web/app/auto-sync.js) syncs once per browser session,
//   and again a moment after each change (a burst of edits makes one sync). It
//   says nothing. Not during a match with Settings' "don't sync during games"
//   set.
//
// When a sync brings new data, the page is drawn again. The sync count in
// the header follows every change.
import * as globalDb from "../data/global-model.js";
import { startAutoSync as autoSync } from "@jon49/web/app/auto-sync.js";
import { header } from "./layout.js";
import { refresh } from "./router.js";
import syncData from "../data/sync.js";

export async function updateSyncCount() {
  header()?.setCount((await globalDb.updated()).length);
}

export async function sync() {
  let result = await syncData();
  await updateSyncCount();
  return result;
}

// A sync, then the page drawn again if it brought new data. Not for a
// handler: refresh() runs after the handler that asks for it.
async function syncAndDraw() {
  let result = await sync();
  if (result.status === 200) await refresh();
  return result;
}

// For the e2e tests (e2e/fixtures.ts): a sync, as the button does, with its
// result, once the page is drawn again.
(window as any).appSync = syncAndDraw;

export function startAutoSync() {
  autoSync({
    sync: syncAndDraw,
    // During a match, with Settings' "Disable auto-sync during games".
    async skip() {
      if (!location.pathname.startsWith("/web/match")) return false;
      return !!(await globalDb.settings()).disableAutoSyncDuringGame;
    },
    changed: updateSyncCount,
  });
}
