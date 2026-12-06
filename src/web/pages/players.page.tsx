import type { Team, TeamPlayer, TeamPlayerStatus } from "../data/db.js";
import { definePage, type LoadContext, type PageProps } from "../app/page.js";
import { formData, formOf } from "../app/form.js";
import { isSharedTeamId, teamGet, playerCreate, teamSave } from "../data/repo-team.js";
import { equals, playerStatus, playersInOrder } from "../data/utils.js";
import { assert, createString25 } from "../data/validation.js";
import { validateObject } from "promise-validation";
import {
  dataPlayerNameStatusValidator,
  dataTeamNameYearActiveValidator,
  queryTeamIdValidator,
} from "../data/validators.js";
import { setupGuide, SetupGuide, type Guide, type SetupGuideLink, Help } from "./_help.js";
import { teamNav } from "./_shared-views.js";

// Tapping a player's status button moves them on to the next status.
const statusCycle: [TeamPlayerStatus, string][] = [
  ["active", "Active"],
  ["inactive", "Inactive"],
  ["sub", "Sub"],
];

function statusLabel(player: TeamPlayer) {
  let current = playerStatus(player);
  return statusCycle.find(([status]) => status === current)![1];
}

function statusAfter(player: TeamPlayer) {
  let i = statusCycle.findIndex(([status]) => status === playerStatus(player));
  return statusCycle[(i + 1) % statusCycle.length][0];
}

interface Props {
  team: Team;
  guide: Guide | null;
}

async function load({ query }: LoadContext): Promise<Props> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let team = await teamGet(teamId);
  return { team, guide: await setupGuide(team) };
}

function Players(props: PageProps<Props>) {
  let team = props.team;
  let players = playersInOrder(team.players);
  let guide: SetupGuideLink | undefined;

  // The count is of active players only, not subs.
  function activeCount() {
    return team.players.filter((x) => playerStatus(x) === "active").length;
  }

  // Saves a player's name, number and status from their row's form.
  async function savePlayer(form: HTMLFormElement, status?: string) {
    let playerId = +form.dataset.playerId!;
    let d = formData(form);
    let {
      name,
      status: newStatus,
      number,
    } = await validateObject({ ...d, status: status ?? d.status }, dataPlayerNameStatusValidator);
    let fresh = await teamGet(team.id);
    let player = fresh.players.find((x) => x.id === playerId);
    await assert.isFalse(!player, `Unknown player "${playerId}"`);
    player = player!;

    // Check for duplicates
    let existingPlayer = fresh.players.find((x) => equals(x.name, name));
    await assert.isFalse(
      !equals(player.name, name) && !!existingPlayer,
      `The player name "${existingPlayer?.name}" has already been chosen.`,
    );

    player.name = name;
    player.active = newStatus !== "inactive";
    if (newStatus === "sub") player.sub = true;
    else delete player.sub;
    player.number = number;
    await teamSave(fresh);

    team = fresh;
    // The rows keep their order; each shows its player as saved.
    players = players.map((x) => fresh.players.find((y) => y.id === x.id) ?? x);
  }

  async function editPlayer(_: Event, form: HTMLFormElement) {
    await savePlayer(form);
    return "Saved!";
  }

  // The status button: saves the player with the next status. The button
  // stays, and keeps its focus.
  async function nextStatus(_: Event, button: HTMLButtonElement) {
    await savePlayer(formOf(button)!, button.dataset.next);
    return "Saved!";
  }

  async function addPlayer(_: Event, form: HTMLFormElement) {
    let { newPlayerName } = await validateObject(formData(form), {
      newPlayerName: createString25("Player Name"),
    });
    let fresh = await teamGet(team.id);
    let existingPlayer = fresh.players.find((x) => equals(x.name, newPlayerName));
    await assert.isFalse(
      !!existingPlayer,
      `The player name "${existingPlayer?.name}" has already been chosen.`,
    );

    let player = await playerCreate(fresh.id, newPlayerName);
    fresh.players.push(player);
    team = fresh;
    players = [...players, player];
    form.reset();
    await guide?.refresh(fresh);
    return "Saved!";
  }

  async function editTeam(_: Event, form: HTMLFormElement) {
    let { name, year, active } = await validateObject(
      formData(form),
      dataTeamNameYearActiveValidator,
    );
    let fresh = await teamGet(team.id);
    fresh.active = active;
    fresh.year = year;
    fresh.name = name;
    await teamSave(fresh);
    team = fresh;
    return "Saved!";
  }

  return (
    <>
      <h2 id="subheading">
        {props.team.name} ({props.team.year})
      </h2>

      <SetupGuide page="players" guide={props.guide} bind={(x) => (guide = x)} />

      <Help>
        <p>
          <strong>Team Settings</strong> change as you type. Set a team you no longer coach to{" "}
          <em>Inactive</em> to hide it from the Teams list.
        </p>
        <p>
          <strong>Players:</strong> type a name and tap <em>Add</em>. A jersey number is optional;
          edit a name or number any time and it saves on its own.
        </p>
        <p>The button beside a player changes what they are. Tap it to move on to the next one:</p>
        <ul>
          <li>
            <strong>Active</strong>: on the roster, in every game, and counted in the total.
          </li>
          <li>
            <strong>Inactive</strong>: left out of games, like a player who has left the team. Their
            stats are kept.
          </li>
          <li>
            <strong>Sub</strong>: a fill-in who plays in games, marked <em>sub</em>, but isn't
            counted in the total.
          </li>
        </ul>
        <p>
          <strong>Share</strong> lets another coach or parent help run the team from their own
          phone.
        </p>
      </Help>

      <nav>
        <ul>
          <li>
            <a href="#team">Team</a>
          </li>
          <li>
            <a href="#players">Players</a>
          </li>
          <li>
            <a href={`/web/share?teamId=${team.id}`}>
              {isSharedTeamId(team.id) ? "Sharing" : "Share"}
            </a>
          </li>
        </ul>
      </nav>

      <h3 id="team">Team Settings</h3>
      <form onchange={editTeam} class="form">
        <div>
          <label for="team-input">Team Name:</label>
          <input id="team-input" name="name" type="text" value={props.team.name} />
        </div>
        <div>
          <label for="year-input">Year:</label>{" "}
          <input id="year-input" name="year" type="text" value={props.team.year} />
        </div>
        <div id="team-active">
          <label class="toggle">
            <input name="active" type="checkbox" checked={props.team.active} />
            <span class="off nc-button" role="button">
              Inactive
            </span>
            <span class="on nc-button" role="button">
              Active
            </span>
          </label>
        </div>
      </form>

      <h3 id="players">Players ({activeCount()})</h3>
      {!players.length && <p id="noPlayers">No players have been added.</p>}

      <div class="player-list player-list-head" aria-hidden="true">
        <span>#</span>
        <span>#</span>
        <span>#</span>
        <span>#</span>
      </div>
      <ul id="playerCards" class="player-list">
        {players.map((player) => (
          <li key={player.id} id={`active-edit-player${player.id}`} class="player-row">
            <form onchange={editPlayer} data-player-id={player.id}>
              <input
                class="player-number"
                name="number"
                type="number"
                value={player.number == null ? "" : String(player.number)}
                placeholder="#"
                aria-label="Number"
              />
              <input
                class="player-name-input"
                name="name"
                type="text"
                value={player.name}
                placeholder="Player name"
                aria-label="Name"
              />
              {/* A real button, so Tab reaches it and Space or Enter presses
                  it, as a tap does. type=button, so Enter in the name field
                  doesn't press it. The hidden field sends the status along
                  when the name or number changes. */}
              <span id={`player-status-${player.id}`} class="status-toggle">
                <input type="hidden" name="status" value={playerStatus(player)} />
                <button
                  id={`player-status-button-${player.id}`}
                  type="button"
                  onclick={nextStatus}
                  data-next={statusAfter(player)}
                  class={`is-${playerStatus(player)} condense-padding nc-button`}
                >
                  {statusLabel(player)}
                </button>
              </span>
            </form>
          </li>
        ))}
      </ul>

      <form class="form add-player" onsubmit={addPlayer}>
        <label for="newPlayer">Add a player</label>
        <fieldset class="nc-join">
          <input
            id="newPlayer"
            name="newPlayerName"
            type="text"
            placeholder="Player name"
            required
            autofocus={!props.team.players.length}
          />
          <button>Add</button>
        </fieldset>
      </form>
    </>
  );
}

export default definePage({
  load,
  title({ team }: Props) {
    return `Players - ${team.name} (${team.year})`;
  },
  nav({ team }: Props) {
    return teamNav(team.id);
  },
  view: Players,
});
