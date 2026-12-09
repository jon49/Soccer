// node snap.mjs URL: sets up a team as bench.mjs does, opens the play view
// with a lineup, GCs, takes a heap snapshot, and sums self size by node type
// and for the top constructor names.
import { chromium } from "@playwright/test";
let base = process.argv[2];
const PLAYERS = ["Ann", "Bo", "Cy", "Dee", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jo", "Kai", "Lu"];
let browser = await chromium.launch();
let context = await browser.newContext();
await context.addInitScript(() => {
  window.e2eAutoSyncOff = true;
});
let page = await context.newPage();
let go = async (p) => {
  await page.goto(base + p);
  await page.locator("#main > *").first().waitFor();
};
await go("/web/teams");
await page.fill("#name", "Hawks");
await page.fill("#year", "2026");
await page.click("form:has(#name) button");
await page.locator("#teams > li").first().waitFor();
await go(`/web/players?teamId=1`);
for (let name of PLAYERS) {
  let n = await page.locator("#playerCards input[name=name]").count();
  await page.fill("#newPlayer", name);
  await page.press("#newPlayer", "Enter");
  await page.locator("#playerCards input[name=name]").nth(n).waitFor();
}
await go(`/web/positions?teamId=1`);
await page.click("text=Use a template.");
await page.locator("#templates button").first().click();
await page.waitForTimeout(300);
await go(`/web/games?teamId=1`);
await page.fill("#gameDate", "2026-11-01T10:00");
await page.fill("#gameOpponent", "Owls");
await page.click("form.form >> button:has-text('Save')");
await page.locator("#games", { hasText: "Owls" }).waitFor();
await go(`/web/match?teamId=1&gameId=1&handler=play`);
await page.waitForTimeout(500);
let cdp = await context.newCDPSession(page);
await cdp.send("HeapProfiler.enable");
await cdp.send("HeapProfiler.collectGarbage");
await cdp.send("HeapProfiler.collectGarbage");
let chunks = [];
cdp.on("HeapProfiler.addHeapSnapshotChunk", (e) => chunks.push(e.chunk));
await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
let snap = JSON.parse(chunks.join(""));
let m = snap.snapshot.meta,
  F = m.node_fields.length;
let ti = m.node_fields.indexOf("type"),
  ni = m.node_fields.indexOf("name"),
  si = m.node_fields.indexOf("self_size");
let types = m.node_types[0],
  byType = {},
  byName = {};
for (let i = 0; i < snap.nodes.length; i += F) {
  let t = types[snap.nodes[i + ti]],
    s = snap.nodes[i + si],
    n = snap.strings[snap.nodes[i + ni]];
  byType[t] = (byType[t] ?? 0) + s;
  if (t === "closure" || t === "object" || t === "code") {
    let k = `${t}:${n}`;
    byName[k] = byName[k] ?? [0, 0];
    byName[k][0] += s;
    byName[k][1]++;
  }
}
let kb = (x) => (x / 1024).toFixed(1);
console.log(
  "by type (KB):",
  Object.entries(byType)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${kb(v)}`)
    .join(", "),
);
let total = Object.values(byType).reduce((a, b) => a + b, 0);
console.log("total KB", kb(total));
console.log(
  "closures:",
  Object.entries(byName)
    .filter(([k]) => k.startsWith("closure:"))
    .reduce((a, [, v]) => a + v[1], 0),
);
await browser.close();
