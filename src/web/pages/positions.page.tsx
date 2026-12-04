import type { Team } from "../data/db.js";
import { Page, type LoadContext } from "../app/page.js";
import { formData } from "../app/form.js";
import { Component } from "../app/runtime.js";
import { teamGet } from "../data/repo-team.js";
import { positionGetAll, positionsSave } from "../data/repo-player-game.js";
import { createArrayOf, createString25, maybe } from "../data/validation.js";
import { queryTeamIdValidator } from "../data/validators.js";
import { validateObject } from "promise-validation";
import { setupGuide, SetupGuide, type Guide } from "./_help.js";
import { teamNav } from "./_shared-views.js";
import { formationName, formationSvg } from "./_formations.js";

// A row of the grid: its positions' names, and the number of its first.
interface Row {
  index: number;
  names: string[];
  first: number;
}

// New rows each time the grid changes size, so each is drawn again.
function rowsOf(positions: string[][]): Row[] {
  let first = 0;
  return positions.map((names, index) => {
    let row = { index, names, first };
    first += names.length;
    return row;
  });
}

const positionValidator = {
  names: createArrayOf(maybe(createString25("Position Name"))),
};

// A row's names, one input each.
class PositionNames extends Component<{ names: string[]; first: number }> {
  render() {
    return (
      <fieldset class="names nc-join">
        {this.props.names.map((name, i) => (
          <input key={i} id={`position${this.props.first + i}`} name="names[]" value={name} />
        ))}
      </fieldset>
    );
  }
}

interface Props {
  team: Team;
  positions: string[][];
  guide: Guide | null;
}

export default class Positions extends Page<Props> {
  positions = this.props.positions;
  rows = rowsOf(this.positions);
  guide?: SetupGuide;

  static async load({ query }: LoadContext): Promise<Props> {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let [{ positions }, team] = await Promise.all([positionGetAll(teamId), teamGet(teamId)]);
    return { team, positions, guide: await setupGuide(team) };
  }

  title() {
    let { team } = this.props;
    return `Formation - ${team.name} (${team.year})`;
  }

  nav() {
    return teamNav(this.props.team.id);
  }

  // The formation as it stands, on a small pitch.
  grid() {
    return this.positions.map((x) => x.length).filter((x) => x);
  }

  caption() {
    let name = formationName(this.grid());
    return name ? `Formation: ${name}` : "No positions yet";
  }

  // + and −: a position more or less in a row, or a row above or below.
  async gridSize(_: Event, button: HTMLButtonElement) {
    let teamId = this.props.team.id;
    let action = button.dataset.action;
    let row = +button.dataset.row!;
    let o = await positionGetAll(teamId);

    let positions = o.positions;
    let xs = positions[row];
    if (xs) {
      xs.length = action === "inc" ? xs.length + 1 : Math.max(0, xs.length - 1);
      for (let j = 0; j < xs.length; j++) xs[j] ??= "";
    }
    if (row === -1) positions.unshift([""]);
    if (row > positions.length - 1) positions.push([""]);

    positions = positions.filter((xs) => xs.length);
    await positionsSave(teamId, { ...o, positions });

    this.positions = positions;
    this.rows = rowsOf(positions);
    await this.guide?.refresh(await teamGet(teamId));
    return "Saved!";
  }

  async editPositions(_: Event, form: HTMLFormElement) {
    let teamId = this.props.team.id;
    let { names } = await validateObject(formData(form), positionValidator);
    let o = await positionGetAll(teamId);
    o.positions = o.positions.map((grid) => names.splice(0, grid.length).map((x) => x || ""));
    await positionsSave(teamId, o);
    this.positions = o.positions;
    return "Saved!";
  }

  render() {
    return (
      <>
        <h2>{this.props.team.name}</h2>

        <SetupGuide page="formation" guide={this.props.guide} bind={(x) => (this.guide = x)} />

        <div id="pageHelp" class="help-popover" popover="" aria-labelledby="pageHelpTitle">
          <div class="help-popover-head">
            <h2 id="pageHelpTitle">How this page works</h2>
            <button
              type="button"
              class="condense-padding"
              popovertarget="pageHelp"
              popovertargetaction="hide"
            >
              Close
            </button>
          </div>
          <div class="help-body">
            <p>
              The formation is the positions your players fill on the field. In a match, the field
              is laid out the same way, and you tap a position to put a player there.
            </p>
            <p>
              The quickest start is a template: tap <em>Use a template</em>, choose how many players
              are on the field at once (4, 7, 9 or 11), and pick a shape.
            </p>
            <p>
              Each row of the grid is a line on the field, from the forwards at the top down to the
              goalkeeper. <em>+</em> and <em>&minus;</em> add or remove a position in a row, and{" "}
              <em>+ Row</em> adds a row above or below. Type in a box to rename a position; each
              name must be different.
            </p>
            <p>The formation belongs to the team, so every game uses it.</p>
          </div>
        </div>

        <p>
          <a
            href={`?handler=showTemplates&teamId=${this.props.team.id}`}
            role="button"
            class="nc-button"
          >
            Use a template.
          </a>
        </p>

        <div class="formation-editor">
          <figure id="formationPreview" class="formation-preview">
            <div class="pitch" innerHTML={formationSvg(this.grid(), { preview: true })}></div>
            <figcaption>{this.caption()}</figcaption>
          </figure>
          <div>
            <h3>Grid</h3>
            <form id="positionsForm" class="form" onchange={this.editPositions}>
              <div class="names-row empty-row">
                <button
                  id="inc--1"
                  type="button"
                  onclick={this.gridSize}
                  data-action="inc"
                  data-row="-1"
                  class="inc add-row"
                  aria-label="Add a row at the top"
                >
                  + Row
                </button>
              </div>
              {this.rows.map((row) => (
                <div key={row} class="names-row">
                  <button
                    id={`dec-${row.index}`}
                    type="button"
                    onclick={this.gridSize}
                    data-action="dec"
                    data-row={row.index}
                    class="inc"
                    aria-label={`Remove a position from row ${row.index + 1}`}
                  >
                    &minus;
                  </button>
                  <PositionNames names={row.names} first={row.first} />
                  <button
                    id={`inc-${row.index}`}
                    type="button"
                    onclick={this.gridSize}
                    data-action="inc"
                    data-row={row.index}
                    class="inc"
                    aria-label={`Add a position to row ${row.index + 1}`}
                  >
                    +
                  </button>
                </div>
              ))}
              <div class="names-row empty-row">
                <button
                  id={`inc-${this.rows.length}`}
                  type="button"
                  onclick={this.gridSize}
                  data-action="inc"
                  data-row={this.rows.length}
                  class="inc add-row"
                  aria-label="Add a row at the bottom"
                >
                  + Row
                </button>
              </div>
            </form>
          </div>
        </div>
      </>
    );
  }
}
