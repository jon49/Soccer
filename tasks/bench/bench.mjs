// node bench.mjs URL RUNS: CPU and memory of the soccer web app in Chromium,
// driven like the e2e tests. Sets up a team (12 players, a formation, a game)
// through the UI, then measures two workloads with CDP Performance metrics:
//   nav:   50 moves between the team's pages by links (app:page)
//   match: 6 rounds in the play view: queue 7 players, swap all, start,
//          4 moves of one player, 3 goals, pause, all out (app:done after each tap)
// and the JS heap (after GC) and DOM nodes on the match page afterwards.
// PROFILE=path also records a CPU profile of each run's match workload, to
// path-N.cpuprofile (open in Chrome DevTools, or sum with prof.mjs).
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";

let base = process.argv[2] ?? "http://localhost:8020";
let runs = +(process.argv[3] ?? 5);
const PLAYERS = ["Ann", "Bo", "Cy", "Dee", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jo", "Kai", "Lu"];

let browser = await chromium.launch();
let profiled = 0;

async function one() {
  let context = await browser.newContext();
  await context.addInitScript(() => {
    window.e2eAutoSyncOff = true;
  });
  let page = await context.newPage();
  page.on("dialog", (x) => x.accept());
  page.on("pageerror", (e) => console.error("pageerror", e.message));

  let go = async (path) => {
    await page.goto(base + path);
    await page.locator("#main > *").first().waitFor();
  };
  let tap = async (action, f) => {
    let done = page.evaluate(
      (action) =>
        new Promise((resolve) => {
          let h = (e) => {
            if (e.detail?.action !== action) return;
            document.removeEventListener("app:done", h);
            resolve(e.detail.failed);
          };
          document.addEventListener("app:done", h);
        }),
      action,
    );
    await f();
    let failed = await Promise.race([
      done,
      new Promise((_, no) =>
        setTimeout(() => no(new Error(`${action}: no app:done ${process.env.STEP}`)), 10000),
      ),
    ]);
    if (failed) throw new Error(`${action} failed`);
  };
  let link = (path) =>
    page.evaluate(
      (href) =>
        new Promise((resolve) => {
          document.addEventListener("app:page", () => resolve(), { once: true });
          let a = document.createElement("a");
          a.href = href;
          document.body.append(a);
          a.click();
          a.remove();
        }),
      path,
    );

  // Setup.
  await go("/web/teams");
  await page.fill("#name", "Hawks");
  await page.fill("#year", "2026");
  await page.click("form:has(#name) button");
  await page.locator("#teams > li").first().waitFor();
  let teamId = 1;
  await go(`/web/players?teamId=${teamId}`);
  for (let name of PLAYERS) {
    let n = await page.locator("#playerCards input[name=name]").count();
    await page.fill("#newPlayer", name);
    await page.press("#newPlayer", "Enter");
    await page.locator("#playerCards input[name=name]").nth(n).waitFor();
  }
  await go(`/web/positions?teamId=${teamId}`);
  await page.click("text=Use a template.");
  // The 7-a-side template if there is one, else the first.
  let templates = page.locator("#templates button");
  let pick = templates.filter({ hasText: /7/ });
  await ((await pick.count()) ? pick.first() : templates.first()).click();
  await page.waitForTimeout(300);
  await go(`/web/games?teamId=${teamId}`);
  await page.fill("#gameDate", "2026-11-01T10:00");
  await page.fill("#gameOpponent", "Owls");
  await page.click("form.form >> button:has-text('Save')");
  await page.locator("#games", { hasText: "Owls" }).waitFor();
  let goal = page.locator("text=Goal").first();

  let cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  let metrics = async () =>
    Object.fromEntries(
      (await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]),
    );
  let measure = async (f) => {
    let a = await metrics();
    let t = performance.now();
    await f();
    let b = await metrics();
    return {
      wall: performance.now() - t,
      script: (b.ScriptDuration - a.ScriptDuration) * 1e3,
      task: (b.TaskDuration - a.TaskDuration) * 1e3,
      layout: (b.LayoutDuration - a.LayoutDuration) * 1e3,
    };
  };

  // Navigation.
  await go("/web/teams");
  let pages = [
    `/web/players?teamId=1`,
    `/web/games?teamId=1`,
    `/web/stats?teamId=1`,
    `/web/positions?teamId=1`,
    `/web/match?teamId=1&gameId=1`,
    `/web/teams`,
    `/web/settings`,
  ];
  let nav = await measure(async () => {
    for (let i = 0; i < 50; i++) await link(pages[i % pages.length]);
  });

  // Match.
  await go(`/web/match?teamId=1&gameId=1&handler=play`);
  let positions = await page.locator(".match-field [data-position]").count();
  let player = (name) =>
    page.locator("[data-player-id]", {
      has: page.locator(".player-name", { hasText: new RegExp(`^${name}\\b`) }),
    });
  let pos = (i) => page.locator(`.match-field [data-position="${i}"]`);
  let profile = process.env.PROFILE;
  if (profile) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
    await cdp.send("Profiler.start");
  }
  let match = await measure(async () => {
    for (let round = 0; round < 6; round++) {
      let names = PLAYERS.slice(round % 3, (round % 3) + positions);
      for (let [i, name] of names.entries()) {
        process.env.STEP = `r${round} queue ${name} ${i}`;
        await player(name).click();
        await tap("updateUserPosition", () => pos(i).click());
      }
      await tap("swapAll", () => page.click(".swap-all"));
      await tap("startGame", () => page.click("#gameStatus"));
      for (let i = 0; i < 4; i++) {
        process.env.STEP = `r${round} move ${i}`;
        await player(names[0]).click();
        await tap("updateUserPosition", () => pos([1, 2, 3, 1][i]).click());
      }
      for (let i = 0; i < 3; i++) {
        process.env.STEP = `r${round} score ${i}`;
        // With the Goal stat on, the score selects, and the scorer is tapped next.
        if (await page.locator(".score[data-status=score]").count()) {
          await page.click(".score[data-status=score]");
          await tap("scorePoint", () => player(names[i]).click());
        } else await tap("scorePoint", () => page.click(".score:not(.score-them)"));
      }
      await tap("pauseGame", () => page.click("#gameStatus"));
      await tap("allOut", () => page.click("button:has-text('All Out')"));
    }
  });
  if (profile) {
    let result = await cdp.send("Profiler.stop");
    writeFileSync(`${profile}-${profiled++}.cpuprofile`, JSON.stringify(result.profile));
  }
  await cdp.send("HeapProfiler.collectGarbage");
  let m = await metrics();
  await context.close();
  return {
    nav,
    match,
    heap: m.JSHeapUsedSize / 1024,
    nodes: m.Nodes,
    listeners: m.JSEventListeners,
    positions,
  };
}

let results = [];
for (let i = 0; i < runs; i++) results.push(await one());
await browser.close();

let median = (xs) => {
  xs = [...xs].sort((a, b) => a - b);
  return xs[Math.floor(xs.length / 2)];
};
let f = (x) => x.toFixed(0).padStart(7);
console.log(`runs: ${runs}, positions on the field: ${results[0].positions} (medians)`);
for (let w of ["nav", "match"]) {
  console.log(
    `${w.padEnd(6)} wall ms ${f(median(results.map((r) => r[w].wall)))}  script ms ${f(median(results.map((r) => r[w].script)))}  task ms ${f(median(results.map((r) => r[w].task)))}  layout ms ${f(median(results.map((r) => r[w].layout)))}`,
  );
}
console.log(
  `heap KB after GC ${f(median(results.map((r) => r.heap)))}  DOM nodes ${f(median(results.map((r) => r.nodes)))}  listeners ${f(median(results.map((r) => r.listeners)))}`,
);
