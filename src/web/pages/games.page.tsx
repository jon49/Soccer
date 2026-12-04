import type { Game, GameState, Team } from "../data/db.js";
import { Page, type LoadContext } from "../app/page.js";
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
import { setupGuide, SetupGuide, type Guide } from "./_help.js";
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
async function cards(team: Team): Promise<Card[]> {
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

export default class Games extends Page<Props> {
  team = this.props.team;
  cards = this.props.cards;
  guide?: SetupGuide;

  static async load({ query }: LoadContext): Promise<Props> {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let team = await teamGet(teamId);
    return { team, cards: await cards(team), guide: await setupGuide(team) };
  }

  title() {
    return "Games";
  }

  nav() {
    return teamNav(this.team.id);
  }

  scheduleUrl() {
    return this.team.scheduleFileId ? getScheduleUrl(this.team.scheduleFileId) : "";
  }

  async addGame(_: Event, form: HTMLFormElement) {
    let {
      date: datetime,
      opponent,
      location,
      home,
    } = await validateObject(formData(form), addGameValidator);
    opponent = opponent || "Unknown";
    let [date, time] = datetime.split("T");

    let team = await teamGet(this.team.id);
    let existing = team.games.find(
      (x) => equals(x.date, date) && equals(x.opponent || "", opponent || ""),
    );
    await assert.isFalse(
      !!existing,
      `The game "${date}${existing?.opponent ? " - " + existing.opponent : ""}" already exists!`,
    );

    team.games.push({
      id: getNewId(team.games.map((x) => x.id)),
      date,
      time,
      home,
      opponent,
      location,
    });
    await teamSave(team);

    // The new game lands in date order.
    this.team = team;
    this.cards = await cards(team);
    form.reset();
    await this.guide?.refresh(team);
    return "Saved!";
  }

  async editGame(_: Event, form: HTMLFormElement) {
    let {
      date: datetime,
      opponent,
      location,
      gameId,
      home,
    } = await validateObject(formData(form), editGameValidator);
    opponent = opponent || "Unknown";
    let [date, time] = datetime.split("T");

    let team = await teamGet(this.team.id);
    await assert.isFalse(
      !!team.games.find((x) => gameId !== x.id && x.date === date && x.opponent === opponent),
      `The game "${date}${opponent ? " - " + opponent : ""}" already exists!`,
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

    // A game whose date changed moves into place.
    this.team = team;
    this.cards = await cards(team);
    return "Saved!";
  }

  async publishSchedule() {
    let team = await teamGet(this.team.id);
    await publishTeamSchedule(team);
    this.team = team;
    return "Saved!";
  }

  render() {
    return (
      <>
        <h2>{this.props.team.name}</h2>

        <SetupGuide page="game" guide={this.props.guide} bind={(x) => (this.guide = x)} />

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
              Add each game on your schedule with the form at the bottom. Tap a game to open it,
              then <strong>Open match</strong> to run it from the sideline. <em>Edit</em> on a card
              changes its date, opponent or place.
            </p>
            <p>
              The soonest game is marked <strong>Next</strong>. A game moves to the bottom of the
              list the day after it's played, and its card shows the final score.
            </p>
            <p>
              <strong>Publish Schedule</strong> makes a web page of your games and scores that
              families can open without the app. You need to be logged in. The link stays the same,
              and the page is updated each time a game ends; tap <em>Republish</em> after other
              changes.
            </p>
          </div>
        </div>

        <div id="schedule-share">
          <form onsubmit={this.publishSchedule}>
            <button>{this.team.scheduleFileId ? "Republish Schedule" : "Publish Schedule"}</button>
          </form>
          {this.team.scheduleFileId && (
            <p>
              Shared schedule:{" "}
              <a href={this.scheduleUrl()} target="_blank">
                {this.scheduleUrl()}
              </a>
            </p>
          )}
        </div>

        <ul id="games" class="game-list">
          {this.cards.map((card) => (
            <li
              key={card.game.id}
              id={`game-${card.game.id}`}
              class={`game-card${card.next ? " is-next" : ""}${card.past ? " is-past" : ""}`}
            >
              <a
                class="game-card-main"
                href={`/web/match?teamId=${this.team.id}&gameId=${card.game.id}`}
              >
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
                <summary aria-label={`Edit the game vs ${card.game.opponent}`}>
                  &#9998; Edit
                </summary>
                <form class="game-edit-form" onsubmit={this.editGame}>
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

        <form class="form" onsubmit={this.addGame}>
          <label for="gameDate">Date/Time</label>
          <input
            id="gameDate"
            type="datetime-local"
            name="date"
            required
            autofocus={!this.props.team.games.length}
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
}
