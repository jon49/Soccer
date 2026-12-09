import { test, expect } from "../fixtures.js";
import { MatchPage } from "../match-page.js";

// A game of 7 a side at 11:30, for the front page: players over the stint
// limit, past half of it and just on, two goals, and a sub waiting. Saved as
// $SHOTS/match-{light,dark}.png, at a phone's size and pixel density.
const PLAYERS = ["Ava", "Ben", "Cora", "Dev", "Eli", "Finn", "Gia", "Hugo", "Iris", "Jay"];

for (let scheme of ["light", "dark"] as const) {
  test(`match in play, ${scheme}`, async ({ newCoach }) => {
    let coach = await newCoach(`front-${scheme}`);
    let { page } = coach;
    await page.clock.install({ time: new Date("2026-09-12T09:00:00") });
    let teamId = await coach.createTeam("Hawks", "2026");
    for (let name of PLAYERS) await coach.addPlayer(teamId, name);
    await coach.goto(`/web/positions?teamId=${teamId}`);
    await page.click("text=Use a template.");
    await page.locator("label:has(input[value='7'])").click();
    await page.locator("#templates button").first().click();
    await expect
      .poll(async () => (await coach.idb(["positions", teamId]))?.positions.flat().length)
      .toBe(7);
    await coach.addGame(teamId, "Owls");

    let match = new MatchPage(coach, teamId, 1, PLAYERS);
    await match.open();
    await match.lineup("Ava", "Ben", "Cora", "Dev", "Eli", "Finn", "Gia");
    await match.start();
    await page.clock.fastForward("06:00");
    await match.goal("Cora");
    await match.queue("Hugo", 1);
    await match.queue("Iris", 4);
    await match.swapAll();
    await page.clock.fastForward("03:00");
    await match.queue("Jay", 3);
    await match.swapAll();
    await page.clock.fastForward("02:30");
    await match.goal("Finn");
    await match.queue("Ben", 6);

    // The same data and time in a phone-sized context, at 2x.
    let now = await page.evaluate(() => Date.now());
    let phone = await page
      .context()
      .browser()!
      .newContext({
        storageState: await page.context().storageState({ indexedDB: true }),
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        colorScheme: scheme,
      });
    let shot = await phone.newPage();
    await shot.clock.install({ time: now });
    await shot.goto(page.url());
    await shot.waitForSelector(".match-field");
    await shot.waitForTimeout(1_500);
    let bench = (await shot.locator(".bench-item").last().boundingBox())!;
    await shot.screenshot({
      path: `${process.env.SHOTS}/match-${scheme}.png`,
      clip: { x: 0, y: 0, width: 390, height: Math.ceil(bench.y + bench.height + 16) },
    });
    await phone.close();
  });
}
