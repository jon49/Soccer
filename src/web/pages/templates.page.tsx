// The formation templates (/web/positions?handler=showTemplates): how many
// players are on the field, then a shape, which replaces the team's
// formation.
import type { TeamId } from "../data/db.js";
import { definePage, type LoadContext, type PageProps } from "../app/page.js";
import { navigate } from "../app/router.js";
import { teamGet } from "../data/repo-team.js";
import { positionGetAll, positionsSave } from "../data/repo-player-game.js";
import { required } from "../data/validation.js";
import { queryTeamIdValidator } from "../data/validators.js";
import { validateObject } from "promise-validation";
import { teamNav } from "./_shared-views.js";
import { formationSvg, getNumberOfPlayers, templates } from "./_formations.js";

const positionNames = ["Striker", "Forward", "Midfield", "Fullback", "Goalkeeper"];

const positionNameSuffix: Record<string, string[]> = {
  "5": ["L", "LC", "C", "RC", "R"],
  "4": ["L", "LC", "RC", "R"],
  "3": ["L", "C", "R"],
  "2": ["L", "R"],
  "1": [""],
};

function setPositions(grid: number[]): string[][] {
  let names = [...positionNames];
  if (grid.length === 4) {
    names.splice(0, 1);
  } else if (grid.length === 3) {
    names.splice(0, 1).splice(3, 1);
  }
  return grid.map((column, i) =>
    positionNameSuffix[column].map((suffix) => `${names[i]} ${suffix}`),
  );
}

interface Props {
  teamId: TeamId;
  title: string;
  count: number;
}

async function load({ query }: LoadContext): Promise<Props> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let [{ positions }, team] = await Promise.all([positionGetAll(teamId), teamGet(teamId)]);
  let count = positions.reduce((acc, xs) => acc + xs.length, 0) || 4;
  return { teamId, title: `Formation - ${team.name} (${team.year})`, count };
}

function Templates(props: PageProps<Props>) {
  let count = props.count;

  function grids() {
    return templates[getNumberOfPlayers(count)];
  }

  // The templates for another number of players.
  function numberOfPlayers(e: Event) {
    count = +(e.target as HTMLInputElement).value;
  }

  async function createFormation(_: Event, form: HTMLFormElement) {
    let teamId = props.teamId;
    let o = await positionGetAll(teamId);
    let grid = await required(grids()[+form.dataset.index!], "Template not found!");
    await positionsSave(teamId, { ...o, positions: setPositions(grid) });
    await navigate(`/web/positions?teamId=${teamId}`, { replace: true });
    return "Saved!";
  }

  return (
    <>
      <a href={`/web/positions?teamId=${props.teamId}`}>Cancel</a>
      <h2>Formation Templates</h2>
      <p>
        Choose how many players are on the field at once, then tap a shape. It replaces the team's
        formation, with each position named for you.
      </p>

      <form onchange={numberOfPlayers}>
        <fieldset class="fieldset-outline">
          <legend>Number of players</legend>
          <label class="inline p-1">
            <input type="radio" name="numberOfPlayers" value="4" checked={props.count === 4} />{" "}
            &nbsp;4{" "}
          </label>{" "}
          <label class="inline p-1">
            <input type="radio" name="numberOfPlayers" value="7" checked={props.count === 7} />{" "}
            &nbsp;7{" "}
          </label>{" "}
          <label class="inline p-1">
            <input type="radio" name="numberOfPlayers" value="9" checked={props.count === 9} />{" "}
            &nbsp;9{" "}
          </label>{" "}
          <label class="inline p-1">
            <input type="radio" name="numberOfPlayers" value="11" checked={props.count === 11} />{" "}
            &nbsp;11{" "}
          </label>{" "}
        </fieldset>
      </form>

      <div id="templates" class="grid" style="--grid-item-width: 250px;">
        {grids().map((grid, i) => (
          <form key={grid} onsubmit={createFormation} class="inline" data-index={i}>
            <button class="outline secondary formation" innerHTML={formationSvg(grid)}></button>
          </form>
        ))}
      </div>
    </>
  );
}

export default definePage({
  load,
  title(props: Props) {
    return props.title;
  },
  nav(props: Props) {
    return teamNav(props.teamId);
  },
  view: Templates,
});
