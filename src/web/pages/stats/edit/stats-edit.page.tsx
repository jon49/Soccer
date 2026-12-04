import type { Stat, Team } from "../../../data/db.js";
import { Page, type LoadContext } from "../../../app/page.js";
import { formData } from "../../../app/form.js";
import { DEFAULT_STALE_AFTER_MINUTES } from "../../match/shared.js";
import { teamGet, teamSave } from "../../../data/repo-team.js";
import { statSave, getStatDescription, statsGetAll } from "../../../data/repo-player-game.js";
import { validateObject } from "promise-validation";
import {
  createCheckbox,
  createIdNumber,
  createString25,
  createPositiveWholeNumber,
  required,
} from "../../../data/validation.js";
import { queryTeamIdValidator } from "../../../data/validators.js";
import { teamNav } from "../../_shared-views.js";

const statValidator = {
  id: createIdNumber("Stat ID"),
  name: createString25("Stat Name"),
  active: createCheckbox,
};

interface Props {
  team: Team;
  stats: Stat[];
}

export default class StatsEdit extends Page<Props> {
  static async load({ query }: LoadContext): Promise<Props> {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let [team, { stats }] = await Promise.all([teamGet(teamId), statsGetAll(teamId)]);
    return { team, stats };
  }

  title() {
    return `Stats — ${this.props.team.name}`;
  }

  nav() {
    return teamNav(this.props.team.id);
  }

  async updateStat(_: Event, form: HTMLFormElement) {
    let teamId = this.props.team.id;
    let { name, active, id } = await validateObject(formData(form), statValidator);
    let { stats } = await statsGetAll(teamId);
    let o = await required(
      stats.find((x) => x.id === id),
      "Could not find activity.",
    );
    o.name = name;
    o.active = active;
    await statSave(teamId, o);
    return "Saved!";
  }

  async basketballMode(_: Event, form: HTMLFormElement) {
    let { basketballMode } = await validateObject(formData(form), {
      basketballMode: createCheckbox,
    });
    let team = await teamGet(this.props.team.id);
    team.basketballMode = basketballMode;
    await teamSave(team);
    return "Saved!";
  }

  async staleAfterMinutes(_: Event, form: HTMLFormElement) {
    let { staleAfterMinutes } = await validateObject(formData(form), {
      staleAfterMinutes: createPositiveWholeNumber("Highlight after minutes"),
    });
    let team = await teamGet(this.props.team.id);
    team.staleAfterMinutes = staleAfterMinutes;
    await teamSave(team);
    return "Saved!";
  }

  render() {
    return (
      <>
        <h2>{this.props.team.name}</h2>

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
              Each stat can be renamed, and turned <em>Active</em> to count it during matches. With{" "}
              <strong>Goal</strong> active, tapping our score in a match asks who scored.
            </p>
            <p>
              <strong>Basketball Mode</strong> lets each score be worth 1, 2 or 3 points.
            </p>
            <p>
              The <strong>highlight</strong> marks a player who has stayed on the field this long
              without coming off, so nobody plays too long without a rest.
            </p>
          </div>
        </div>

        <div class="row">
          {this.props.stats.map((stat) => (
            <form key={stat.id} onchange={this.updateStat}>
              <input type="hidden" name="id" value={String(stat.id)} />
              <input type="text" maxlength="25" name="name" value={stat.name} />
              <br />
              <label class="toggle">
                <input type="checkbox" name="active" checked={stat.active} />
                <span class="off nc-button" role="button">
                  Inactive
                </span>
                <span class="on nc-button" role="button">
                  Active
                </span>
              </label>
              <br />
              <br />
              {getStatDescription(stat.id) && (
                <details>
                  <summary>Description</summary>
                  <p>{getStatDescription(stat.id)}</p>
                </details>
              )}
            </form>
          ))}

          <form onchange={this.basketballMode}>
            <label class="toggle">
              <input
                type="checkbox"
                name="basketballMode"
                checked={!!this.props.team.basketballMode}
              />
              <span class="off nc-button" role="button">
                Soccer Mode
              </span>
              <span class="on nc-button" role="button">
                Basketball Mode
              </span>
            </label>
          </form>

          <form onchange={this.staleAfterMinutes}>
            <label for="staleAfterMinutes">
              Highlight players in a position for this many minutes without a substitution
            </label>
            <input
              id="staleAfterMinutes"
              type="number"
              min="0"
              name="staleAfterMinutes"
              value={String(this.props.team.staleAfterMinutes ?? DEFAULT_STALE_AFTER_MINUTES)}
            />
            <small>Set to 0 to turn the highlight off.</small>
          </form>
        </div>
      </>
    );
  }
}
