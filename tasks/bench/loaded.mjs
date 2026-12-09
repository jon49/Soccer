// node loaded.mjs URL: the JS a fresh visit loads for /web/teams, and what
// opening the match play view adds (raw bytes and gzip -9 of each body).
import { chromium } from "@playwright/test";
import { gzipSync } from "node:zlib";
let base = process.argv[2];
let browser = await chromium.launch();
let ctx = await browser.newContext({ serviceWorkers: "block" });
await ctx.addInitScript(() => {
  window.e2eAutoSyncOff = true;
});
let page = await ctx.newPage();
let seen = new Map();
page.on("response", async (r) => {
  if (!r.url().endsWith(".js")) return;
  try {
    let b = await r.body();
    seen.set(r.url(), b);
  } catch {}
});
let sum = () => {
  let raw = 0,
    gz = 0;
  for (let b of seen.values()) {
    raw += b.length;
    gz += gzipSync(b, { level: 9 }).length;
  }
  return { files: seen.size, raw, gz };
};
await page.goto(base + "/web/teams");
await page.locator("#main > *").first().waitFor();
await page.waitForTimeout(800);
let start = sum();
await page.fill("#name", "Hawks");
await page.fill("#year", "2026");
await page.click("form:has(#name) button");
await page.waitForTimeout(300);
await page.goto(base + "/web/games?teamId=1");
await page.waitForTimeout(500);
await page.fill("#gameDate", "2099-11-01T10:00");
await page.fill("#gameOpponent", "Owls");
await page.click("form.form >> button:has-text('Save')");
await page.waitForTimeout(300);
seen.clear();
await page.goto(base + "/web/match?teamId=1&gameId=1&handler=play");
await page.locator("#matchPlay").waitFor();
await page.waitForTimeout(800);
let play = sum();
console.log(JSON.stringify({ start, play }));
await browser.close();
