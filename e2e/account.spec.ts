import { test, expect, sql, hex } from "./fixtures.js";

const userId = (email: string) => sql(`SELECT hex(id) FROM _user WHERE email = '${email}'`);
const count = (query: string) => +sql(`SELECT COUNT(*) FROM ${query}`);

test.describe("deleting your account", () => {
  test("removes the account and its data, on the server and on this device", async ({
    newCoach,
  }) => {
    let a = await newCoach("a");
    let teamId = await a.createTeam("Hawks", "2026");
    await a.addPlayer(teamId, "Ann");
    await a.sync();
    let id = userId(a.email);
    expect(count(`user_data WHERE hex(user) = '${id}'`)).toBeGreaterThan(0);

    expect(await a.deleteAccount()).toEqual(["Your account and its data were deleted."]);

    expect(count(`_user WHERE hex(id) = '${id}'`)).toBe(0);
    expect(count(`user_data WHERE hex(user) = '${id}'`)).toBe(0);
    await expect(a.page.locator("#auth-link")).toHaveText("Login");
    await expect(a.page.locator("#account")).toBeEmpty();
    expect(await a.idb("auth_token")).toBeFalsy();
    expect(await a.idb("refresh_token")).toBeFalsy();
    expect(await a.idb(["team", teamId])).toBeUndefined();
    expect(await a.teamNames()).toEqual([]);

    // The account is gone, so its password no longer logs in. (The link is to
    // /login, which the servers send on to /login/.)
    await a.page.locator("#auth-link").click();
    await a.page.waitForURL("**/login/");
    await a.fillLogin();
    await expect(a.page.locator("main .message")).toBeVisible();
    expect(a.page.url()).toContain("/login");
  });

  test("keeps the theme this device was set to", async ({ newCoach }) => {
    let a = await newCoach("a");
    await a.goto("/web/settings");
    await a.tap("theme", () => a.page.click("button[aria-label='Switch to dark theme']"));
    await a.deleteAccount();
    expect(await a.idb("settings")).toMatchObject({ theme: "dark" });
  });

  test("logs the coach's other devices out on their next sync", async ({ newCoach, device }) => {
    let a = await newCoach("a");
    await a.createTeam("Hawks", "2026");
    await a.sync();
    let a2 = await device(a.email);
    await a2.sync();
    expect(await a2.teamNames()).toEqual(["Hawks - 2026"]);

    await a.deleteAccount();

    await a2.sync();
    expect(await a2.idb("auth_token")).toBeFalsy();
    await a2.goto("/web/teams");
    await expect(a2.page.locator("#auth-link")).toHaveText("Login");
  });

  test("leaves a shared team with the other coaches", async ({ newCoach }) => {
    let a = await newCoach("a");
    let teamId = await a.createTeam("Hawks", "2026");
    await a.addPlayer(teamId, "Ann");
    let { space, invite } = await a.shareTeam(teamId);
    let b = await newCoach("b");
    await b.join(invite);
    await b.addPlayer(space, "Bo");
    await b.sync();
    let rows = count(`user_data WHERE hex(space) = '${hex(space)}'`);

    await a.deleteAccount();

    // A's rows in the team stay, no longer tied to A.
    expect(count(`user_data WHERE hex(space) = '${hex(space)}'`)).toBe(rows);
    expect(count(`spaces WHERE hex(id) = '${hex(space)}'`)).toBe(1);
    await b.sync();
    expect(await b.teamNames()).toEqual(["Hawks - 2026 Shared"]);
    expect(await b.playerNames(space)).toEqual(["Ann", "Bo"]);
    expect(await b.members(space)).toEqual([`${b.email} (you)`]);
  });

  test("deletes a shared team nobody else is in", async ({ newCoach }) => {
    let a = await newCoach("a");
    let { space } = await a.shareTeam(await a.createTeam("Hawks", "2026"));
    expect(count(`user_data WHERE hex(space) = '${hex(space)}'`)).toBeGreaterThan(0);

    await a.deleteAccount();

    expect(count(`spaces WHERE hex(id) = '${hex(space)}'`)).toBe(0);
    expect(count(`user_data WHERE hex(space) = '${hex(space)}'`)).toBe(0);
  });

  test("when the server can't be reached, keeps the account and this device's data", async ({
    newCoach,
  }) => {
    let a = await newCoach("a");
    let teamId = await a.createTeam("Hawks", "2026");
    await a.context.route("**/api/auth/v1/delete", (x) => x.abort("internetdisconnected"));

    expect(await a.deleteAccount()).toEqual([
      "You appear to be offline. Connect to the internet and try again.",
    ]);

    expect(count(`_user WHERE email = '${a.email}'`)).toBe(1);
    expect(await a.idb("auth_token")).toBeTruthy();
    expect(await a.idb(["team", teamId])).toBeTruthy();
    await expect(a.page.locator("#account button")).toHaveText("Delete account");
  });

  test("waits for a sync in flight, even one started on another page", async ({ newCoach }) => {
    let a = await newCoach("a");
    let teamId = await a.createTeam("Hawks", "2026");
    // Hold the sync at the server for a while, and note when it goes through
    // and when the delete is sent.
    let syncHeld = false;
    let syncReleased = 0;
    let deleteSent = 0;
    await a.context.route("**/api/data", async (route) => {
      syncHeld = true;
      await new Promise((x) => setTimeout(x, 2000));
      syncReleased = Date.now();
      await route.continue();
    });
    await a.context.route("**/api/auth/v1/delete", async (route) => {
      deleteSent = Date.now();
      await route.continue();
    });

    // Both wait their turn in the page (@jon49/web/app/sync-queue.js), which
    // a link to Settings doesn't load again.
    let synced = a.sync();
    await expect.poll(() => syncHeld).toBe(true);
    // The page wasn't loaded again, so creating the team's "Saved!" may show too.
    expect(await a.deleteAccount({ link: true })).toContain(
      "Your account and its data were deleted.",
    );

    expect((await synced).status).toBe(200);
    expect(syncReleased).toBeGreaterThan(0);
    expect(deleteSent).toBeGreaterThanOrEqual(syncReleased);
    expect(await a.idb(["team", teamId])).toBeUndefined();
    expect(await a.teamNames()).toEqual([]);
  });

  test("is offered only while logged in", async ({ newCoach }) => {
    let a = await newCoach("a");
    await a.goto("/web/settings");
    await expect(a.page.locator("#account button")).toHaveText("Delete account");
    await a.logout();
    await a.goto("/web/settings");
    await expect(a.page.locator("#account button")).toHaveCount(0);
  });
});

test.describe("deleting the data on this device", () => {
  test("clears this device and logs it out, and a login brings it back", async ({ newCoach }) => {
    let a = await newCoach("a");
    let teamId = await a.createTeam("Hawks", "2026");
    await a.addPlayer(teamId, "Ann");
    await a.goto("/web/settings");
    await expect(a.page.locator("#localData")).toContainText("haven't synced yet");
    await a.sync();
    await a.goto("/web/settings");
    await expect(a.page.locator("#localData")).toContainText("Everything here has synced");

    await a.page.click("#localData button");
    await a.page.waitForURL(/\/web\/teams/);
    await expect(a.page.locator("#noTeams.welcome")).toBeVisible();
    await expect(a.page.locator("#auth-link")).toHaveText("Login");
    expect(await a.idb(["team", teamId])).toBeUndefined();
    expect(await a.idb("auth_token")).toBeFalsy();

    // The account and its data are still on the server.
    await a.login();
    await a.sync();
    expect(await a.teamNames()).toEqual(["Hawks - 2026"]);
  });

  test("warns that nothing is backed up when logged out", async ({ newCoach }) => {
    let a = await newCoach("a");
    await a.logout();
    await a.createTeam("Hawks", "2026");
    await a.goto("/web/settings");
    await expect(a.page.locator("#localData")).toContainText("gone for good");
    await a.page.click("#localData button");
    await a.page.waitForURL(/\/web\/teams/);
    expect(await a.teamNames()).toEqual([]);
  });
});
