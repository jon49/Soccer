import type { Game, Team } from "../data/db.js";
import { definePage, type PageProps } from "../app/page.js";
import { formData } from "../app/form.js";
import * as globalDb from "../data/global-model.js";
import { isSharedTeamId, teamGetAll, teamsCreate } from "../data/repo-team.js";
import { formatGameDate, formatGameTime, todayDateString } from "../data/utils.js";
import { dataTeamNameYearValidator } from "../data/validators.js";
import { validateObject } from "promise-validation";
import type { SetupStep } from "./setup-guide-logic.js";
import { nextSetupStepFor, Help } from "./_help.js";
import { teamsNav } from "./_shared-views.js";

// A team's card: its soonest game today or later, and its next setup step.
interface Card {
  team: Team;
  next?: Game;
  step?: SetupStep;
}

async function card(team: Team): Promise<Card> {
  let today = todayDateString();
  let next = [...team.games]
    .filter((x) => x.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""))[0];
  return { team, next, step: await nextSetupStepFor(team) };
}

interface Props {
  cards: Card[];
  // Every team, inactive ones too.
  total: number;
  loggedIn: boolean;
}

// For a coach who isn't logged in: what logging in is for.
function LoginTip() {
  return (
    <p>
      <a href="/login">Log in</a> to back your teams up, use them on your other devices, or share a
      team with another coach. Got an invite link from a coach? Open it to join their team.
    </p>
  );
}

async function load(): Promise<Props> {
  let [{ teams, total }, loggedIn] = await Promise.all([
    teamGetAll("active"),
    globalDb.isLoggedIn(),
  ]);
  return { cards: await Promise.all(teams.map(card)), total, loggedIn };
}

function Teams(props: PageProps<Props>) {
  let cards = props.cards;
  let total = props.total;
  // Showing the inactive teams too.
  let all = false;
  let year = String(new Date().getFullYear());

  async function addTeam(_: Event, form: HTMLFormElement) {
    let d = await validateObject(formData(form), dataTeamNameYearValidator);
    let team = await teamsCreate(d);
    cards = [...cards, await card(team)];
    total++;
    form.reset();
    return "Saved!";
  }

  // "Show all teams": adds the inactive ones.
  async function showAll() {
    let { teams } = await teamGetAll("inactive");
    cards = [...cards, ...(await Promise.all(teams.map(card)))];
    all = true;
  }

  return (
    <>
      <h2>Teams</h2>

      {total > 0 && (
        <Help>
          <p>
            Each team keeps its own players, formation, games and stats. Tap a team's name to open
            it; its pages are in the tabs along the top: Players, Games, Stats and Formation.
          </p>
          <p>
            A team that isn't finished setting up shows its next step. Tap <strong>Games</strong> on
            a card to go straight to its schedule.
          </p>
          <p>
            Teams set to Inactive (on the team's Players page) are hidden here until you tap{" "}
            <em>Show all teams</em>.
          </p>
          {!props.loggedIn && <LoginTip />}
        </Help>
      )}

      <ul id="teams" class="team-list">
        {cards.map((card) => (
          <li key={card.team.id} class="team-card">
            <a class="team-name" href={`/web/players?teamId=${card.team.id}`}>
              {card.team.name} - {card.team.year}
              {isSharedTeamId(card.team.id) ? " " : ""}
              {isSharedTeamId(card.team.id) && <span class="badge">Shared</span>}
            </a>
            {card.next ? (
              <p class="team-next">
                Next:{" "}
                <a href={`/web/match?teamId=${card.team.id}&gameId=${card.next.id}`}>
                  {formatGameDate(card.next.date)}
                  {card.next.time ? ` · ${formatGameTime(card.next.time)}` : ""} vs{" "}
                  {card.next.opponent}
                </a>
              </p>
            ) : (
              <p class="team-next team-next-none">No upcoming games</p>
            )}
            {card.step && (
              <p class="team-setup">
                Next step: <a href={card.step.url}>{card.step.title}</a>
              </p>
            )}
            <a class="team-games" href={`/web/games?teamId=${card.team.id}`}>
              Games
            </a>
          </li>
        ))}
      </ul>

      {!cards.length && total > 0 && <p id="noTeams">No active teams.</p>}
      {/* The first visit: what the app is for and the steps to a first match. */}
      {total === 0 && (
        <section id="noTeams" class="welcome">
          <p>
            <strong>Welcome!</strong> This app helps you run your games from the sideline: who's on
            the field, where they're playing, how long they've been on and the score, so every
            player gets their share of time.
          </p>
          <p>Getting set up takes a few minutes:</p>
          <ol>
            <li>
              <strong>Make a team</strong>, just below.
            </li>
            <li>
              <strong>Add players</strong> to its roster.
            </li>
            <li>
              <strong>Set up a formation</strong>: the positions on the field.
            </li>
            <li>
              <strong>Add a game</strong> to the schedule.
            </li>
            <li>
              On game day, <strong>open the game and run the match</strong>.
            </li>
          </ol>
          <p>
            The app walks you through each step. Everything is saved on this device and works
            without a connection.
          </p>
          {!props.loggedIn && <LoginTip />}
        </section>
      )}

      {!all && total > cards.length && (
        <p>
          <a id="allTeams" href="?all" onclick={showAll}>
            Show all teams.
          </a>
        </p>
      )}

      <h3>Add a team</h3>

      <form class="form" onsubmit={addTeam}>
        <div>
          <label for="name">Team Name</label>
          <input id="name" name="name" type="text" autofocus={!cards.length} required />
        </div>
        <div>
          <label for="year">Year</label>
          <input id="year" name="year" type="text" required value={year} />
        </div>
        <button>Save</button>
      </form>
    </>
  );
}

export default definePage({
  load,
  title() {
    return "Teams";
  },
  nav() {
    return teamsNav();
  },
  view: Teams,
});
