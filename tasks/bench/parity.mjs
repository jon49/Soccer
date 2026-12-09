// node parity.mjs OLD_URL NEW_URL [DIR]: sets up the same team in both builds, then
// prints, for each page, any difference in the text it shows (innerText of
// <main> and the header) and in its elements (tag#id.class, attributes but
// the generated ones), old build against new. Each snapshot is written to
// DIR/old and DIR/new (default ./parity).
import { chromium } from "@playwright/test";

let [oldUrl, newUrl, dir = "parity"] = process.argv.slice(2);
const PLAYERS = ["Ann", "Bo", "Cy", "Dee", "Eve", "Fay"];
let browser = await chromium.launch();

async function snapshots(base) {
  let context = await browser.newContext();
  await context.addInitScript(() => {
    window.e2eAutoSyncOff = true;
  });
  let page = await context.newPage();
  page.on("dialog", (x) => x.accept());
  page.on("pageerror", (e) => console.error(base, "pageerror", e.message));
  page.on("console", (m) => m.type() === "error" && console.error(base, "console", m.text()));
  let go = async (path) => {
    await page.goto(base + path);
    await page.locator("#main > *").first().waitFor();
    await page.waitForTimeout(150);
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
      new Promise((_, no) => setTimeout(() => no(new Error(`${action}: no app:done`)), 10000)),
    ]);
    if (failed) throw new Error(`${action} failed`);
    await page.waitForTimeout(100);
  };
  let shots = {};
  let shot = async (name) => {
    shots[name] = await page.evaluate(() => {
      let skip = new Set(["data-root", "x", "style"]);
      let walk = (el, depth) => {
        let attrs = Array.from(el.attributes)
          .filter(
            (a) => !skip.has(a.name) && !/^data-(start|total|game-total|game-start)$/.test(a.name),
          )
          .map((a) => `${a.name}=${JSON.stringify(a.value)}`)
          .sort()
          .join(" ");
        let line = `${"  ".repeat(depth)}<${el.tagName.toLowerCase()}${attrs ? " " + attrs : ""}>`;
        return [
          line,
          ...Array.from(el.children)
            .filter((x) => x.tagName !== "TEMPLATE")
            .flatMap((x) => walk(x, depth + 1)),
        ];
      };
      let main = document.getElementById("main");
      let header = document.getElementById("header");
      let text = (el) => (el?.innerText ?? "").replace(/\d\d:\d\d/g, "00:00");
      return {
        text: [text(header), text(main)].join("\n----\n"),
        tree: [...(header ? walk(header, 0) : []), ...walk(main, 0)].join("\n"),
      };
    });
  };

  await go("/web/teams");
  await shot("teams-empty");
  await page.fill("#name", "Hawks");
  await page.fill("#year", "2026");
  await tap("addTeam", () => page.click("form:has(#name) button"));
  await shot("teams-added");
  await go("/web/players?teamId=1");
  await shot("players-empty");
  for (let name of PLAYERS) {
    await page.fill("#newPlayer", name);
    await tap("addPlayer", () => page.press("#newPlayer", "Enter"));
  }
  await shot("players");
  await tap("nextStatus", () => page.locator(".status-toggle button").nth(5).click());
  await tap("nextStatus", () => page.locator(".status-toggle button").nth(5).click());
  await shot("players-sub");
  await go("/web/positions?teamId=1");
  await shot("positions-empty");
  await page.click("text=Use a template.");
  await page.locator("#templates").waitFor();
  await page.waitForTimeout(150);
  await shot("templates");
  await page.check("input[value='7']");
  await page.waitForTimeout(300);
  await shot("templates-7");
  await page.locator("#templates button").first().click();
  await page.locator("#positionsForm").waitFor();
  await page.waitForTimeout(300);
  await shot("positions");
  await tap("addPosition", () => page.click("#addPosition0"));
  await shot("positions-inc");
  await go("/web/games?teamId=1");
  await shot("games-empty");
  await page.fill("#gameDate", "2099-11-01T10:00");
  await page.fill("#gameOpponent", "Owls");
  await tap("addGame", () => page.click("form.form >> button:has-text('Save')"));
  await page.fill("#gameDate", "2020-11-01T10:00");
  await page.fill("#gameOpponent", "Hens");
  await page.fill("#gameLocation", "Park");
  await tap("addGame", () => page.click("form.form >> button:has-text('Save')"));
  await shot("games");
  await go("/web/match?teamId=1&gameId=1");
  await shot("match");
  await go("/web/match?teamId=1&gameId=1&handler=play");
  await shot("play-empty");
  let player = (name) =>
    page.locator("[data-player-id]", {
      has: page.locator(".player-name", { hasText: new RegExp(`^${name}\\b`) }),
    });
  let pos = (i) => page.locator(`.match-field [data-position="${i}"]`);
  for (let [i, name] of ["Ann", "Bo", "Cy"].entries()) {
    await player(name).click();
    await tap("updateUserPosition", () => pos(i).click());
  }
  await shot("play-queued");
  await tap("swapAll", () => page.click(".swap-all"));
  await shot("play-lineup");
  await player("Dee").click();
  await tap("updateUserPosition", () => pos(0).click());
  await shot("play-next");
  await tap("startGame", () => page.click("#gameStatus"));
  await shot("play-started");
  await player("Eve").click();
  await tap("playerNotPlaying", () => page.click("[data-target=notPlaying]"));
  await shot("play-notplaying");
  if (await page.locator(".score[data-status=score]").count()) {
    await page.click(".score[data-status=score]");
    await tap("scorePoint", () => player("Ann").click());
  } else await tap("scorePoint", () => page.click(".score:not(.score-them)"));
  await tap("oPointsIncPlay", () => page.click("#opponentPoints"));
  await tap("pauseGame", () => page.click("#gameStatus"));
  await shot("play-paused");
  await tap("endGame", () => page.click(".match-bar .match-end:has-text('End')"));
  await shot("play-ended");
  await go("/web/match?teamId=1&gameId=1");
  await shot("match-ended");
  await go("/web/stats?teamId=1");
  await shot("stats");
  await page.click("#percentagePlayed");
  await page.waitForTimeout(300);
  await shot("stats-pct");
  await page.click("#activitiesPerformed");
  await page.waitForTimeout(300);
  await shot("stats-points");
  await page.click("#statSubs");
  await page.waitForTimeout(300);
  await shot("stats-subs");
  await go("/web/stats/edit?teamId=1");
  await shot("stats-edit");
  await go("/web/settings");
  await shot("settings");
  await go("/web/share?teamId=1");
  await shot("share");
  await go("/web/install");
  await shot("install");
  await go("/web/join?code=nope");
  await shot("join");
  await go("/web/teams");
  await shot("teams");
  await context.close();
  return shots;
}

let a = await snapshots(oldUrl);
let b = await snapshots(newUrl);
await browser.close();

import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
mkdirSync(`${dir}/old`, { recursive: true });
mkdirSync(`${dir}/new`, { recursive: true });
for (let name of Object.keys(a)) {
  for (let kind of ["text", "tree"]) {
    writeFileSync(`${dir}/old/${name}.${kind}`, a[name][kind] + "\n");
    writeFileSync(`${dir}/new/${name}.${kind}`, (b[name]?.[kind] ?? "MISSING") + "\n");
  }
}
try {
  execFileSync("diff", ["-r", `${dir}/old`, `${dir}/new`], { stdio: "inherit" });
  console.log("no differences");
} catch {}
