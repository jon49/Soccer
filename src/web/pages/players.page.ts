import type { Team, TeamPlayer, TeamPlayerStatus } from "../data/db.js";
import type { Actions, Page, Query } from "../app/page.js";
import { append, replace, remove } from "@jon49/web/app/dom.js";
import { html } from "../../../compiler/runtime.js";
import { isSharedTeamId, teamGet, playerCreate, teamSave } from "../data/repo-team.js";
import { equals, playerStatus, playersInOrder, when } from "../data/utils.js";
import { assert, createString25 } from "../data/validation.js";
import { validate, validateObject } from "promise-validation";
import {
  dataPlayerNameStatusValidator,
  dataTeamNameYearActiveValidator,
  queryTeamIdPlayerIdValidator,
  queryTeamIdValidator,
} from "../data/validators.js";
import { helpView, setupGuide, setupGuideView, type SetupGuide } from "./_help-views.js";
import { teamNav } from "./_shared-views.js";

interface PlayersEditView {
  team: Team;
  guide: SetupGuide;
}

async function start(query: any): Promise<PlayersEditView> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);

  let team = await teamGet(teamId);

  return { team, guide: await setupGuide(team) };
}

function render(o: PlayersEditView) {
  let { team, guide } = o;

  return html`
<h2 id=subheading>${o?.team.name ?? "Unknown"} (${o?.team.year})</h2>

$${setupGuideView(guide, "players")}

$${helpView(
    html`
    <p>
      <strong>Team Settings</strong> change as you type. Set a team you no longer coach to
      <em>Inactive</em> to hide it from the Teams list.
    </p>
    <p>
      <strong>Players:</strong> type a name and tap <em>Add</em>. A jersey number is optional; edit a
      name or number any time and it saves on its own.
    </p>
    <p>The button beside a player changes what they are. Tap it to move on to the next one:</p>
    <ul>
      <li><strong>Active</strong>: on the roster, in every game, and counted in the total.</li>
      <li>
        <strong>Inactive</strong>: left out of games, like a player who has left the team. Their stats
        are kept.
      </li>
      <li>
        <strong>Sub</strong>: a fill-in who plays in games, marked <em>sub</em>, but isn't counted in
        the total.
      </li>
    </ul>
    <p><strong>Share</strong> lets another coach or parent help run the team from their own phone.</p>
  `,
  )}

<nav>
    <ul>
        <li><a href="#team">Team</a></li>
        <li><a href="#players">Players</a></li>
        <li><a href="/web/share?teamId=${team.id}">${
          isSharedTeamId(team.id) ? "Sharing" : "Share"
        }</a></li>
    </ul>
</nav>

<h3 id=team>Team Settings</h3>
<form
    _change=editTeam
    class=form
    >
    <div>
        <label for=teamInput>Team Name:</label><input id=teamInput name=name type=text value="${team.name}">
    </div>
    <div>
        <label for=yearInput>Year:</label> <input id=yearInput name=year type=text value="${team.year}">
    </div>
    <div id=teamActive>
        <label class=toggle>
            <input name=active type=checkbox $${when(team.active, "checked")}>
            <span class="off nc-button" role="button">Inactive</span>
            <span class="on nc-button" role="button">Active</span>
        </label>
    </div>
</form>

$${playersHeading(team)}
$${when(
    !team.players.length,
    () =>
      html`
      <p id="noPlayers">No players have been added.</p>
    `,
  )}

<div class="player-list player-list-head" aria-hidden=true>
    <span>#</span><span>#</span><span>#</span><span>#</span>
</div>
<ul id=playerCards class=player-list>
    ${playersInOrder(team.players).map((x) => playerView(x))}
</ul>

<form
    class="form add-player"
    _submit="addPlayer reset"
    >
    <label for=newPlayer>Add a player</label>
    <fieldset class=nc-join>
        <input
            id=newPlayer
            name=newPlayerName
            type=text
            placeholder="Player name"
            required
            ${when(!team.players.length, "autofocus")}>
        <button>Add</button>
    </fieldset>
</form>
`;
}

// The count is of active players only, not subs; editPlayer and addPlayer
// send it back so it stays right as players are toggled or added.
function playersHeading(team: Team) {
  let count = team.players.filter((x) => playerStatus(x) === "active").length;
  return html`<h3 id=players>Players (${count})</h3>`;
}

// Tapping the button moves the player on to the next status.
const statusCycle: [TeamPlayerStatus, string][] = [
  ["active", "Active"],
  ["inactive", "Inactive"],
  ["sub", "Sub"],
];

// A real button, so Tab reaches it and Space or Enter presses it, as a tap
// does. It shows the current status and names the next one in data-next;
// the hidden field sends the current one along when the name or number
// changes. type=button, so Enter in the name field doesn't press it.
function statusToggle(player: TeamPlayer) {
  let current = playerStatus(player);
  let i = statusCycle.findIndex(([status]) => status === current);
  let [, label] = statusCycle[i];
  let [next] = statusCycle[(i + 1) % statusCycle.length];
  return html`
<span id="playerStatus${player.id}" class=status-toggle>
    <input type=hidden name=status value="${current}">
    <button
        id="playerStatusButton${player.id}"
        type=button
        _click=nextStatus
        data-next="${next}"
        class="is-${current} condense-padding nc-button">${label}</button>
</span>`;
}

function playerView(player: TeamPlayer) {
  return html`
<li class="player-row">
    <form _change=editPlayer data-player-id="${player.id}">
        <input
            class=player-number
            name=number
            type=number
            value="${player.number}"
            placeholder="#"
            aria-label="Number">
        <input
            name=name
            type=text
            value="${player.name}"
            placeholder="Player name"
            aria-label="Name">
        $${statusToggle(player)}
    </form>
</li>`;
}

// Saves a player's name, number and status from their row's form.
async function savePlayer(q: Query, d: Record<string, any>) {
  let [{ teamId, playerId }, { name: playerName, status, number }] = await validate([
    validateObject(q, queryTeamIdPlayerIdValidator),
    validateObject(d, dataPlayerNameStatusValidator),
  ]);
  let team = await teamGet(teamId);

  let playerIndex = team.players.findIndex((x) => x.id === playerId);
  await assert.isFalse(playerIndex === -1, `Unknown player "${playerId}"`);
  let player = team.players[playerIndex];

  // Check for duplicates
  let existingPlayer = team.players.find((x) => equals(x.name, playerName));
  await assert.isFalse(
    !equals(player.name, playerName) && !!existingPlayer,
    `The player name "${existingPlayer?.name}" has already been chosen.`,
  );

  player.name = playerName;
  player.active = status !== "inactive";
  if (status === "sub") player.sub = true;
  else delete player.sub;
  player.number = number;
  // Player name will also need to be updated for the individual player when implemented!
  await teamSave(team);

  await replace(playersHeading(team));
  return { team, player };
}

const actions: Actions = {
  async editPlayer({ data, query }) {
    await savePlayer(query, data);
    return "Saved!";
  },

  // The status button: saves the player with the next status and draws the
  // button again, which keeps its focus (replace).
  async nextStatus({ data, query }) {
    let { player } = await savePlayer(query, { ...data, status: query.next });
    await replace(statusToggle(player));
    return "Saved!";
  },

  async addPlayer({ data, query }) {
    let [{ teamId }, { newPlayerName }] = await validate([
      validateObject(query, queryTeamIdValidator),
      validateObject(data, { newPlayerName: createString25("Player Name") }),
    ]);

    let team = await teamGet(teamId);

    let existingPlayer = team.players.find((x) => equals(x.name, newPlayerName));
    await assert.isFalse(
      !!existingPlayer,
      `The player name "${existingPlayer?.name}" has already been chosen.`,
    );

    let player = await playerCreate(teamId, newPlayerName);
    team.players.push(player);

    await append("playerCards", playerView(player));
    remove("noPlayers");
    await replace(playersHeading(team), setupGuideView(await setupGuide(team), "players"));
    return "Saved!";
  },

  async editTeam({ data, query }) {
    let [{ name: newTeamName, year, active }, { teamId }] = await validate([
      validateObject(data, dataTeamNameYearActiveValidator),
      validateObject(query, queryTeamIdValidator),
    ]);

    let team = await teamGet(teamId);
    team.active = active;
    team.year = year;
    team.name = newTeamName;
    await teamSave(team);
    return "Saved!";
  },
};

export default {
  async render({ query }) {
    let result = await start(query);
    return {
      main: render(result),
      nav: teamNav(result.team.id),
      title: `Players - ${result.team.name} (${result.team.year})`,
    };
  },
  actions,
} satisfies Page;
