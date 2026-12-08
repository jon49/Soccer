import type { Team, TeamId } from "../data/db.js";
import type { Actions, Page } from "../app/page.js";
import { replace } from "@jon49/web/app/dom.js";
import { navigate } from "@jon49/web/app/router.js";
import html from "html-template-tag-stream";
import { teamGet } from "../data/repo-team.js";
import { positionGetAll, positionsSave } from "../data/repo-player-game.js";
import {
  createArrayOf,
  createPositiveWholeNumber,
  createString25,
  createNumber,
  maybe,
  required,
} from "../data/validation.js";
import { queryTeamIdValidator } from "../data/validators.js";
import { validateObject } from "promise-validation";
import { helpView, setupGuideView } from "./_help-views.js";
import { teamNav } from "./_shared-views.js";
import { when } from "../data/utils.js";

interface PositionView {
  positions: string[][];
  team: Team;
}

async function start(query: any): Promise<PositionView> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let [positions, team] = await Promise.all([positionGetAll(teamId), teamGet(teamId)]);
  return { positions: positions.positions, team };
}

function render({ team, positions }: PositionView) {
  return html`
<h2>${team.name}</h2>

${setupGuideView(team, "formation")}

${helpView(
  html`
    <p>
      The formation is the positions your players fill on the field. In a match, the field is laid out
      the same way, and you tap a position to put a player there.
    </p>
    <p>
      The quickest start is a template: tap <em>Use a template</em>, choose how many players are on the
      field at once (4, 7, 9 or 11), and pick a shape.
    </p>
    <p>
      Each row of the grid is a line on the field, from the forwards at the top down to the goalkeeper.
      <em>+</em> and <em>&minus;</em> add or remove a position in a row, and <em>+ Row</em> adds a row
      above or below. Type in a box to rename a position; each name must be different.
    </p>
    <p>The formation belongs to the team, so every game uses it.</p>
  `,
)}

<p>
  <a href="?handler=showTemplates&teamId=${team.id}" role="button" class="nc-button">Use a template.</a>
</p>

<div class=formation-editor>
  ${formationPreview(positions)}
  <div>
    <h3>Grid</h3>
    ${positionsNameView(positions)}
  </div>
</div>`;
}

// The formation as it stands, on a small pitch. Rebuilt with the grid
// whenever a row changes size.
function formationPreview(positions: string[][]) {
  let grid = positions.map((x) => x.length).filter((x) => x);
  let name = formationName(grid);
  return html`<figure id=formationPreview class=formation-preview>
    <div class=pitch>${getTemplate(grid, { preview: true })}</div>
    <figcaption>${name ? `Formation: ${name}` : "No positions yet"}</figcaption>
  </figure>`;
}

function positionsNameView(positions: string[][]) {
  return html`<form
  id=positionsForm
  class=form
  _change=editPositions>
  ${function* positionViews() {
    let row = 0;
    yield html`
      <div class="names-row empty-row">
        <button
          id="addRowAbove"
          type="button"
          _click="addRowAbove"
          class="inc add-row"
          aria-label="Add a row at the top"
        >
          + Row
        </button>
      </div>
    `;

    for (let xs of positions) {
      yield html`<div class="names-row">
<button id="removePosition${row}" type=button _click=removePosition data-row="${row}" class=inc aria-label="Remove a position from row ${row + 1}">&minus;</button>
            <fieldset class="names nc-join">`;
      yield xs.map((x) => html`<input name="names[]" value="${x}">`);
      yield html`</fieldset>
<button id="addPosition${row}" type=button _click=addPosition data-row="${row}" class=inc aria-label="Add a position to row ${row + 1}">+</button>
    </div>`;
      row++;
    }

    yield html`
      <div class="names-row empty-row">
        <button
          id="addRowBelow"
          type="button"
          _click="addRowBelow"
          class="inc add-row"
          aria-label="Add a row at the bottom"
        >
          + Row
        </button>
      </div>
    `;
  }}
</form>`;
}

const templates = {
  "4": [
    [1, 2, 1],
    [1, 1, 2],
  ],
  "7": [
    [1, 3, 2, 1],
    [1, 2, 3, 1],
    [2, 2, 2, 1],
  ],
  "9": [
    [2, 3, 3, 1],
    [3, 3, 2, 1],
    [2, 4, 2, 1],
    [3, 2, 3, 1],
  ],
  "11": [
    [2, 4, 4, 1],
    [3, 3, 4, 1],
    [2, 5, 3, 1],
    [1, 3, 2, 4, 1],
    [3, 4, 3, 1],
  ],
};

type PossibleTemplatePlayerCounts = keyof typeof templates;

function getNumberOfPlayers(numberOfPlayers: number): PossibleTemplatePlayerCounts {
  if (["4", "7", "9", "11"].includes("" + numberOfPlayers)) {
    // @ts-ignore
    return "" + numberOfPlayers;
  }
  return "4";
}

// Rows run down from the top. A template keeps the top clear for its name;
// the preview spreads them over the whole pitch.
function getCircles({
  count,
  y,
  total,
  spread,
}: {
  count: number;
  y: number;
  total: number;
  spread?: boolean;
}) {
  let x = Math.round(1e4 / (count + 1)) / 100;
  let cy = spread ? (100 * (y - 0.5)) / total : 90 * (y / total);
  let circles = "";
  for (let i = 0; i < count; i++) {
    circles += `<circle cx="${x * (i + 1)}%" cy="${cy}%" r="3%" fill="currentColor" />`;
  }
  return circles;
}

// Defenders first, as formations are named: "1-2-1". With four or more rows
// the last is the goalkeeper, who isn't counted.
function formationName(positions: number[]) {
  return positions.length === 3
    ? [...positions].reverse().join("-")
    : [...positions].reverse().slice(1).join(" - ");
}

function getTemplate(positions: number[], { preview = false } = {}) {
  let name = formationName(positions);
  return html`
<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
  $${preview ? "" : `<text x="1%" y="10%" fill="currentColor" font-weight="bold" font-size="20">${name}</text>`}
  $${function* rows() {
    let total = positions.length;
    let y = 1;
    for (let count of positions) {
      yield getCircles({ count, y, total, spread: preview });
      y++;
    }
  }}
</svg>
`;
}

function getTemplates(numberOfPlayers: number) {
  let playerCount = getNumberOfPlayers(numberOfPlayers);
  let grid = templates[playerCount];
  return html`
<div id=templates class=grid style="--grid-item-width: 250px;">
    ${grid.map(
      (x, i) => html`
  <form _submit=createFormation class=inline>
  <button class="outline secondary">${getTemplate(x)}</button>
  <input type=hidden name=index value="${i}">
  <input type=hidden name=numberOfPlayers value="${numberOfPlayers}">
  </form>`,
    )}
</div>`;
}

async function getPositionTemplates(teamId: TeamId) {
  let { positions } = await positionGetAll(teamId);
  let positionCount = positions.reduce((acc, xs) => acc + xs.length, 0) || 4;

  return html`
    <a href="/web/positions?teamId=${teamId}">Cancel</a>
    <h2>Formation Templates</h2>
    <p>Choose how many players are on the field at once, then tap a shape.
    It replaces the team's formation, with each position named for you.</p>

    <form _change=numberOfPlayers>
      <fieldset class=fieldset-outline>
        <legend>Number of players</legend>
        <label class="inline p-1">
          <input type=radio name=numberOfPlayers value=4 ${when(positionCount === 4, "checked")}>
          &nbsp;4
        </label>
        <label class="inline p-1">
          <input type=radio name=numberOfPlayers value=7 ${when(positionCount === 7, "checked")}>
          &nbsp;7
        </label>
        <label class="inline p-1">
          <input type=radio name=numberOfPlayers value=9 ${when(positionCount === 9, "checked")}>
          &nbsp;9
        </label>
        <label class="inline p-1">
          <input type=radio name=numberOfPlayers value=11 ${when(positionCount === 11, "checked")}>
          &nbsp;11
        </label>
      </fieldset>
    </form>

    ${getTemplates(positionCount)}
`;
}

const positionNames = ["Striker", "Forward", "Midfield", "Fullback", "Goalkeeper"];

const positionNameSuffix = {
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
  let positions = [];
  for (let i = 0; i < grid.length; i++) {
    let column = grid[i];
    let name = names[i];
    let row = [];
    // @ts-ignore
    for (let suffix of positionNameSuffix["" + column]) {
      row.push(`${name} ${suffix}`);
    }
    positions.push(row);
  }

  return positions;
}

const positionValidator = {
  names: createArrayOf(maybe(createString25("Position Name"))),
};

const rowValidator = {
  ...queryTeamIdValidator,
  row: (num: number) => createNumber("Row", num),
};

// The grid's + and − buttons change the team's formation with `resize`, then
// draw the grid and its preview again. Each button keeps its focus, as the
// one drawn in its place has its id.
async function resizeGrid(teamId: TeamId, resize: (positions: string[][]) => void) {
  let o = await positionGetAll(teamId);
  resize(o.positions);
  let positions = o.positions.filter((xs) => xs.length);
  await positionsSave(teamId, { ...o, positions });

  await replace(
    positionsNameView(positions),
    formationPreview(positions),
    setupGuideView(await teamGet(teamId), "formation"),
  );
  return "Saved!";
}

const actions: Actions = {
  async addRowAbove({ query }) {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    return resizeGrid(teamId, (rows) => rows.unshift([""]));
  },

  async addRowBelow({ query }) {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    return resizeGrid(teamId, (rows) => rows.push([""]));
  },

  async addPosition({ query }) {
    let { teamId, row } = await validateObject(query, rowValidator);
    return resizeGrid(teamId, (rows) => rows[row]?.push(""));
  },

  async removePosition({ query }) {
    let { teamId, row } = await validateObject(query, rowValidator);
    return resizeGrid(teamId, (rows) => rows[row]?.pop());
  },

  async editPositions({ query, data }) {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let { names } = await validateObject(data, positionValidator);
    let o = await positionGetAll(teamId);
    let positions: string[][] = [];
    for (let grid of o.positions) {
      positions.push(names.splice(0, grid.length).map((x) => x || ""));
    }
    o.positions = positions;
    await positionsSave(teamId, o);
    return "Saved!";
  },

  async createFormation({ query, data }) {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let { index, numberOfPlayers } = await validateObject(data, {
      index: createPositiveWholeNumber("Index"),
      numberOfPlayers: createPositiveWholeNumber("Number of Players"),
    });

    let o = await positionGetAll(teamId);
    let playerCount = getNumberOfPlayers(numberOfPlayers);
    let grid = await required(templates[playerCount][index], "Template not found!");
    let positions = setPositions(grid);

    await positionsSave(teamId, {
      ...o,
      positions,
    });

    await navigate(`/web/positions?teamId=${teamId}`, { replace: true });
    return "Saved!";
  },

  // The templates for another number of players.
  async numberOfPlayers({ data }) {
    let { numberOfPlayers } = await validateObject(data, {
      numberOfPlayers: createPositiveWholeNumber("Number of Players"),
    });
    await replace(getTemplates(numberOfPlayers));
  },
};

export default {
  async render({ query }) {
    const result = await start(query);
    return {
      main:
        query.handler === "showTemplates" ? getPositionTemplates(result.team.id) : render(result),
      nav: teamNav(result.team.id),
      title: `Formation - ${result.team.name} (${result.team.year})`,
    };
  },
  actions,
} satisfies Page;
