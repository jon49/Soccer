import type { Game, GameState, Team, TeamId } from "../data/db.js";
import type { Actions, Page } from "../app/page.js";
import { replace } from "@jon49/web/app/dom.js";
import { html } from "../../../compiler/runtime.js";
import { teamGet, teamSave, gameStatesGet } from "../data/repo-team.js";
import { publishTeamSchedule, getScheduleUrl } from "../data/repo-schedule.js";
import {
  when,
  equals,
  getNewId,
  formatGameDate,
  formatGameTime,
  todayDateString,
} from "../data/utils.js";
import {
  assert,
  createCheckbox,
  createDateTimeString,
  createIdNumber,
  createString50,
  maybe,
  required,
} from "../data/validation.js";
import { queryTeamIdValidator } from "../data/validators.js";
import { validate, validateObject } from "promise-validation";
import { helpView, setupGuide, setupGuideView, type SetupGuide } from "./_help-views.js";
import { teamNav } from "./_shared-views.js";

interface GameView {
  team: Team;
  gameStates: Map<number, GameState>;
}

async function start(query: any) {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let team = await teamGet(teamId);
  let [states, guide] = await Promise.all([gameStatesGet(teamId, team.games), setupGuide(team)]);
  let gameStates = new Map(states.map((x) => [x.gameId, x]));
  return { team, gameStates, guide };
}

// A game sinks to the bottom of the list a day after it's played — games on
// today's date or in the future stay up top.
function isUpcoming(game: Game): boolean {
  return todayDateString() <= game.date;
}

// Soonest game first; once a game is more than a day past, it moves to the
// bottom (oldest-played last), without disturbing the upcoming order above it.
function orderedGames(games: Game[]): Game[] {
  let sorted = [...games].sort((a, b) => a.date.localeCompare(b.date));
  return [...sorted.filter(isUpcoming), ...sorted.filter((x) => !isUpcoming(x))];
}

function render({ team, gameStates, guide }: GameView & { guide: SetupGuide }) {
  return html`
<h2>${team.name}</h2>

$${setupGuideView(guide, "game")}

$${helpView(
    html`
    <p>
      Add each game on your schedule with the form at the bottom. Tap a game to open it, then
      <strong>Open match</strong> to run it from the sideline. <em>Edit</em> on a card changes its date,
      opponent or place.
    </p>
    <p>
      The soonest game is marked <strong>Next</strong>. A game moves to the bottom of the list the day
      after it's played, and its card shows the final score.
    </p>
    <p>
      <strong>Publish Schedule</strong> makes a web page of your games and scores that families can open
      without the app. You need to be logged in. The link stays the same, and the page is updated each
      time a game ends; tap <em>Republish</em> after other changes.
    </p>
  `,
  )}

<div id=scheduleShare>
    $${getScheduleShareView(team)}
</div>

$${gamesView({ team, gameStates })}

<h3>Add a game</h3>

<form class="form" _submit="addGame reset">
    <label for=gameDate>Date/Time</label>
    <input id=gameDate type=datetime-local name=date required ${when(team.games.length === 0, "autofocus")}>

    <div class=grid style="--grid-item-width: 300px;">
        <div>
            <label for=gameOpponent>Opponent</label>
            <input id=gameOpponent type=text name=opponent required>
        </div>
        <div>
            <label for=gameLocation>Location</label>
            <input id=gameLocation type=text name=location>
        </div>
    </div>

    <label class=toggle>
        <input type=checkbox name=home>
        <span class="off condense-padding nc-button" role="button">Visiting</span>
        <span class="on condense-padding nc-button" role="button">Home</span>
    </label> <button>Save</button>
</form>
`;
}

function gamesView({ team, gameStates }: GameView) {
  let games = orderedGames(team.games);
  let next = games.find(isUpcoming);
  return html`
<ul id=games class=game-list>
    ${games.map((x) => getGameView(team.id, x, gameStates.get(x.id), x === next))}
</ul>`;
}

async function gamesViewFor(team: Team) {
  let states = await gameStatesGet(team.id, team.games);
  return gamesView({ team, gameStates: new Map(states.map((x) => [x.gameId, x])) });
}

function getScheduleShareView(team: Team) {
  if (!team.scheduleFileId) {
    return html`
      <form _submit="publishSchedule">
        <button>Publish Schedule</button>
      </form>
    `;
  }

  let url = getScheduleUrl(team.scheduleFileId);
  return html`
<form _submit=publishSchedule>
    <button>Republish Schedule</button>
</form>
<p>Shared schedule: <a href="${url}" target=_blank>${url}</a></p>
`;
}

async function renderMain(query: any) {
  return render(await start(query));
}

// Only games that have been started have a meaningful score.
function formatScore(gameState: GameState | undefined) {
  if (!gameState?.status) return "";
  return `${gameState.points} – ${gameState.opponentPoints}`;
}

// A card per game, opening its game page. The next game is marked and past
// games are muted. Edit opens a form in the card.
function getGameView(
  teamId: TeamId,
  game: Game,
  gameState: GameState | undefined,
  isNext: boolean,
) {
  let teamQuery = `teamId=${teamId}`;
  let id = game.id;
  let datetime = game.date && game.time ? `${game.date}T${game.time}` : "";
  let score = formatScore(gameState);
  let past = !isUpcoming(game);
  return html`<li id=game${id} class="game-card$${isNext ? " is-next" : ""}$${past ? " is-past" : ""}">
    <a class=game-card-main href="/web/match?$${teamQuery}&gameId=${id}">
        <span>$${when(
          isNext,
          () => html`<span class="game-next-tag">Next</span> `,
        )}${formatGameDate(game.date)}$${when(game.time, (time) => ` · ${formatGameTime(time)}`)}</span>
        <span class=game-opponent>vs ${game.opponent}</span>
        $${when(game.location, (location) => html`<span class=game-where>${location}</span>`)}
    </a>
    <span class=game-side>
        <span class=badge>${game.home ? "Home" : "Away"}</span>
        $${when(score, (score) => html`<span class=game-score>${score}</span>`)}
    </span>
    <details class=game-edit>
        <summary aria-label="Edit the game vs ${game.opponent}">&#9998; Edit</summary>
        <form class=game-edit-form _submit=editGame>
            <input type=hidden name=gameId value="${id}">
            <label for="editDate${id}">Date/Time</label>
            <input id="editDate${id}" type=datetime-local name=date required value="$${datetime}">
            <label for="editOpponent${id}">Opponent</label>
            <input id="editOpponent${id}" type=text name=opponent required value="${game.opponent}">
            <label for="editLocation${id}">Location</label>
            <input id="editLocation${id}" type=text name=location value="${game.location}">
            <label class=toggle>
                <input type=checkbox name=home $${when(game.home, "checked")}>
                <span class="off condense-padding nc-button" role="button">Visiting</span>
                <span class="on condense-padding nc-button" role="button">Home</span>
            </label>
            <button>Save</button>
        </form>
    </details>
</li>`;
}

let addGameValidator = {
  date: createDateTimeString("Game Date"),
  opponent: createString50("Game Opponent"),
  location: maybe(createString50("Game Location")),
  home: createCheckbox,
};

let editGameValidator = {
  ...addGameValidator,
  gameId: createIdNumber("Game ID"),
};

const actions: Actions = {
  async addGame({ data, query }) {
    let [{ date: datetime, opponent, location, home }, { teamId }] = await validate([
      validateObject(data, addGameValidator),
      validateObject(query, queryTeamIdValidator),
    ]);

    opponent = opponent || "Unknown";

    let [date, time] = datetime.split("T");

    let team = await teamGet(teamId);
    let existingTeam = team.games.find(
      (x) => equals(x.date, date) && equals(x.opponent || "", opponent || ""),
    );
    await assert.isFalse(
      !!team.games.find((x) => equals(x.date, date) && equals(x.opponent || "", opponent || "")),
      `The game "${date}${when(existingTeam?.opponent, " - " + existingTeam?.opponent)}" already exists!`,
    );

    let gameId = getNewId(team.games.map((x) => x.id));

    team.games.push({
      id: gameId,
      date,
      time,
      home,
      opponent,
      location,
    });

    await teamSave(team);

    // The whole list, so the new game lands in date order.
    let [games, guide] = await Promise.all([gamesViewFor(team), setupGuide(team)]);
    await replace(games, setupGuideView(guide, "game"));
    return "Saved!";
  },

  async editGame({ data, query }) {
    let [{ date: datetime, opponent, location, gameId, home }, { teamId }] = await validate([
      validateObject(data, editGameValidator),
      validateObject(query, queryTeamIdValidator),
    ]);

    opponent = opponent || "Unknown";

    let [date, time] = datetime.split("T");

    let team = await teamGet(teamId);
    await assert.isFalse(
      !!team.games.find((x) => gameId !== x.id && x.date === date && x.opponent === opponent),
      `The game "${date}${when(opponent, " - " + opponent)}" already exists!`,
    );

    let game = await required(
      team.games.find((x) => gameId === x.id),
      "Could not find game!",
    );
    game.opponent = opponent;
    game.date = date;
    game.time = time;
    game.home = home;
    game.location = location;

    await teamSave(team);

    // The whole list, so a game whose date changed moves into place.
    await replace(await gamesViewFor(team));
    return "Saved!";
  },

  async publishSchedule({ query }) {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let team = await teamGet(teamId);
    await publishTeamSchedule(team);

    await replace(html`<div id=scheduleShare>$${getScheduleShareView(team)}</div>`);
    return "Saved!";
  },
};

export default {
  async render({ query }) {
    return {
      main: await renderMain(query),
      nav: teamNav((await validateObject(query, queryTeamIdValidator)).teamId),
      title: "Games",
    };
  },
  actions,
} satisfies Page;
