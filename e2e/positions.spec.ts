import { test, expect } from "./fixtures.js";

test("the formation grid's + and − add and take away rows and positions", async ({ newCoach }) => {
  let coach = await newCoach("coach");
  let { page } = coach;
  let teamId = await coach.createTeam("Hawks", "2026");
  await coach.goto(`/web/positions?teamId=${teamId}`);

  // The rows' sizes as saved, and the buttons' taps, each waited for.
  let grid = async () =>
    (await coach.idb<{ positions: string[][] }>(["positions", teamId]))?.positions.map(
      (x) => x.length,
    );
  let tap = async (action: string, label: string) => {
    let { failed } = await coach.tap(action, () =>
      page.getByRole("button", { name: label, exact: true }).click(),
    );
    expect(failed).toBe(false);
  };

  await tap("addRowBelow", "Add a row at the bottom");
  expect(await grid()).toEqual([1]);
  // The grid is drawn again; the button tapped keeps the focus.
  await expect(page.locator("#addRowBelow")).toBeFocused();

  await tap("addPosition", "Add a position to row 1");
  await tap("addRowAbove", "Add a row at the top");
  expect(await grid()).toEqual([1, 2]);
  await expect(page.locator("#addRowAbove")).toBeFocused();
  await expect(page.locator("#positionsForm input[name='names[]']")).toHaveCount(3);
  await expect(page.locator(".formation-preview circle")).toHaveCount(3);

  await tap("removePosition", "Remove a position from row 2");
  expect(await grid()).toEqual([1, 1]);
  await expect(page.locator("#removePosition1")).toBeFocused();

  // A row's last position taken away takes the row with it.
  await tap("removePosition", "Remove a position from row 1");
  expect(await grid()).toEqual([1]);
  await expect(page.locator("#positionsForm input[name='names[]']")).toHaveCount(1);
});
