import type { Game, GameState, Team } from "../data/db.js";
import { definePage, type LoadContext, type PageProps } from "../app/page.js";
import { formData } from "../app/form.js";
import { teamGet, teamSave, gameStatesGet } from "../data/repo-team.js";
import { publishTeamSchedule, getScheduleUrl } from "../data/repo-schedule.js";
import {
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
import { validateObject } from "promise-validation";
import { setupGuide, SetupGuide, type Guide, type SetupGuideLink, Help } from "./_help.js";
import { teamNav } from "./_shared-views.js";

// A game sinks to the bottom of the list a day after it's played — games on
// today's date or in the future stay up top.
function isUpcoming(game: Game): boolean {
  return todayDateString() <= game.date;
}

// Only games that have been started have a meaningful score.
function formatScore(gameState: GameState | undefined) {
  if (!gameState?.status) return "";
  return `${gameState.points} – ${gameState.opponentPoints}`;
}

// A card per game, opening its game page. The next game is marked and past
// games are muted. Edit opens a form in the card.
interface Card {
  game: Game;
  score: string;
  next: boolean;
  past: boolean;
}

// Soonest game first; once a game is more than a day past, it moves to the
// bottom (oldest-played last), without disturbing the upcoming order above it.
async function loadCards(team: Team): Promise<Card[]> {
  let states = new Map((await gameStatesGet(team.id, team.games)).map((x) => [x.gameId, x]));
  let sorted = [...team.games].sort((a, b) => a.date.localeCompare(b.date));
  let games = [...sorted.filter(isUpcoming), ...sorted.filter((x) => !isUpcoming(x))];
  let next = games.find(isUpcoming);
  return games.map((game) => ({
    game,
    score: formatScore(states.get(game.id)),
    next: game === next,
    past: !isUpcoming(game),
  }));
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

interface Props {
  team: Team;
  cards: Card[];
  guide: Guide | null;
}

async function load({ query }: LoadContext): Promise<Props> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let team = await teamGet(teamId);
  return { team, cards: await loadCards(team), guide: await setupGuide(team) };
}

function Games(props: PageProps<Props>) {
  let team = props.team;
  let cards = props.cards;
  let guide: SetupGuideLink | undefined;

  function scheduleUrl() {
    return team.scheduleFileId ? getScheduleUrl(team.scheduleFileId) : "";
  }

  async function addGame(_: Event, form: HTMLFormElement) {
    let {
      date: datetime,
      opponent,
      location,
      home,
    } = await validateObject(formData(form), addGameValidator);
    opponent = opponent || "Unknown";
    let [date, time] = datetime.split("T");

    let fresh = await teamGet(team.id);
    let existing = fresh.games.find(
      (x) => equals(x.date, date) && equals(x.opponent || "", opponent || ""),
    );
    await assert.isFalse(
      !!existing,
      `The game "${date}${existing?.opponent ? " - " + existing.opponent : ""}" already exists!`,
    );

    fresh.games.push({
      id: getNewId(fresh.games.map((x) => x.id)),
      date,
      time,
      home,
      opponent,
      location,
    });
    await teamSave(fresh);

    // The new game lands in date order.
    team = fresh;
    cards = await loadCards(fresh);
    form.reset();
    await guide?.refresh(fresh);
    return "Saved!";
  }

  async function editGame(_: Event, form: HTMLFormElement) {
    let {
      date: datetime,
      opponent,
      location,
      gameId,
      home,
    } = await validateObject(formData(form), editGameValidator);
    opponent = opponent || "Unknown";
    let [date, time] = datetime.split("T");

    let fresh = await teamGet(team.id);
    await assert.isFalse(
      !!fresh.games.find((x) => gameId !== x.id && x.date === date && x.opponent === opponent),
      `The game "${date}${opponent ? " - " + opponent : ""}" already exists!`,
    );
    let game = await required(
      fresh.games.find((x) => gameId === x.id),
      "Could not find game!",
    );
    game.opponent = opponent;
    game.date = date;
    game.time = time;
    game.home = home;
    game.location = location;
    await teamSave(fresh);

    // A game whose date changed moves into place.
    team = fresh;
    cards = await loadCards(fresh);
    return "Saved!";
  }

  async function publishSchedule() {
    let fresh = await teamGet(team.id);
    await publishTeamSchedule(fresh);
    team = fresh;
    return "Saved!";
  }

  return (
    <>
      <h2>{props.team.name}</h2>

      <SetupGuide page="game" guide={props.guide} bind={(x) => (guide = x)} />

      <Help>
        <p>
          Add each game on your schedule with the form at the bottom. Tap a game to open it, then{" "}
          <strong>Open match</strong> to run it from the sideline. <em>Edit</em> on a card changes
          its date, opponent or place.
        </p>
        <p>
          The soonest game is marked <strong>Next</strong>. A game moves to the bottom of the list
          the day after it's played, and its card shows the final score.
        </p>
        <p>
          <strong>Publish Schedule</strong> makes a web page of your games and scores that families
          can open without the app. You need to be logged in. The link stays the same, and the page
          is updated each time a game ends; tap <em>Republish</em> after other changes.
        </p>
      </Help>

      <div id="schedule-share">
        <form onsubmit={publishSchedule}>
          <button>{team.scheduleFileId ? "Republish Schedule" : "Publish Schedule"}</button>
        </form>
        {team.scheduleFileId && (
          <p>
            Shared schedule:{" "}
            <a href={scheduleUrl()} target="_blank">
              {scheduleUrl()}
            </a>
          </p>
        )}
      </div>

      <ul id="games" class="game-list">
        {cards.map((card) => (
          <li
            key={card.game.id}
            id={`game-${card.game.id}`}
            class={`game-card${card.next ? " is-next" : ""}${card.past ? " is-past" : ""}`}
          >
            <a class="game-card-main" href={`/web/match?teamId=${team.id}&gameId=${card.game.id}`}>
              <span class="game-when">
                {card.next && <span class="game-next-tag">Next</span>}
                {card.next ? " " : ""}
                {formatGameDate(card.game.date)}
                {card.game.time ? ` · ${formatGameTime(card.game.time)}` : ""}
              </span>
              <span class="game-opponent">vs {card.game.opponent}</span>
              {card.game.location && <span class="game-where">{card.game.location}</span>}
            </a>
            <span class="game-side">
              <span class="badge">{card.game.home ? "Home" : "Away"}</span>
              {card.score && <span class="game-score">{card.score}</span>}
            </span>
            <details class="game-edit">
              <summary aria-label={`Edit the game vs ${card.game.opponent}`}>&#9998; Edit</summary>
              <form class="game-edit-form" onsubmit={editGame}>
                <input type="hidden" name="gameId" value={String(card.game.id)} />
                <label for={`edit-date-${card.game.id}`}>Date/Time</label>
                <input
                  id={`edit-date-${card.game.id}`}
                  type="datetime-local"
                  name="date"
                  required
                  value={
                    card.game.date && card.game.time ? `${card.game.date}T${card.game.time}` : ""
                  }
                />
                <label for={`edit-opponent-${card.game.id}`}>Opponent</label>
                <input
                  id={`edit-opponent-${card.game.id}`}
                  type="text"
                  name="opponent"
                  required
                  value={card.game.opponent ?? ""}
                />
                <label for={`edit-location-${card.game.id}`}>Location</label>
                <input
                  id={`edit-location-${card.game.id}`}
                  type="text"
                  name="location"
                  value={card.game.location ?? ""}
                />
                <label class="toggle">
                  <input type="checkbox" name="home" checked={!!card.game.home} />
                  <span class="off condense-padding nc-button" role="button">
                    Visiting
                  </span>
                  <span class="on condense-padding nc-button" role="button">
                    Home
                  </span>
                </label>
                <button>Save</button>
              </form>
            </details>
          </li>
        ))}
      </ul>

      <h3>Add a game</h3>

      <form class="form" onsubmit={addGame}>
        <label for="gameDate">Date/Time</label>
        <input
          id="gameDate"
          type="datetime-local"
          name="date"
          required
          autofocus={!props.team.games.length}
        />
        <div class="grid" style="--grid-item-width: 300px;">
          <div>
            <label for="gameOpponent">Opponent</label>
            <input id="gameOpponent" type="text" name="opponent" required />
          </div>
          <div>
            <label for="gameLocation">Location</label>
            <input id="gameLocation" type="text" name="location" />
          </div>
        </div>
        <label class="toggle">
          <input id="home" type="checkbox" name="home" />
          <span class="off full-width condense-padding nc-button" role="button">
            Visiting
          </span>
          <span class="on full-width condense-padding nc-button" role="button">
            Home
          </span>
        </label>{" "}
        <button>Save</button>
      </form>
    </>
  );
}

export default definePage({
  load,
  title() {
    return "Games";
  },
  nav({ team }: Props) {
    return teamNav(team.id);
  },
  view: Games,
});
