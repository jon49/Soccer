import type { Game, Team } from "../data/db.js";
import type { Page } from "../app/page.js";
import { append, remove } from "@jon49/web/app/dom.js";
import * as globalDb from "../data/global-model.js";
import { html } from "../../../compiler/runtime.js";
import { isSharedTeamId, teamGetAll, teamsCreate } from "../data/repo-team.js";
import { formatGameDate, formatGameTime, todayDateString, when } from "../data/utils.js";
import { dataTeamNameYearValidator } from "../data/validators.js";
import { validateObject } from "promise-validation";
import { helpView, nextSetupStepFor } from "./_help-views.js";
import type { SetupStep } from "./setup-guide-logic.js";
import { teamsNav } from "./_shared-views.js";

const render = async () => {
  let [{ teams, total }, loggedIn] = await Promise.all([
    teamGetAll("active"),
    globalDb.isLoggedIn(),
  ]);
  let wasFiltered = total > teams.length;
  let teamCards = await teamViews(teams);

  return html`
<h2>Teams</h2>

$${when(total, () =>
    helpView(html`
    <p>Each team keeps its own players, formation, games and stats. Tap a
    team's name to open it; its pages are in the tabs along the top: Players,
    Games, Stats and Formation.</p>
    <p>A team that isn't finished setting up shows its next step. Tap
    <strong>Games</strong> on a card to go straight to its schedule.</p>
    <p>Teams set to Inactive (on the team's Players page) are hidden here
    until you tap <em>Show all teams</em>.</p>
    $${loggedIn ? "" : loginTip()}`),
  )}

<ul id=teams class=team-list>
    ${teamCards}
</ul>

$${when(!teams.length, () =>
    total
      ? html`
        <p id="noTeams">No active teams.</p>
      `
      : welcomeView(loggedIn),
  )}

$${
    wasFiltered
      ? html`
        <p><a id="allTeams" href="?all" _click="all">Show all teams.</a></p>
      `
      : ""
  }

<h3>Add a team</h3>

<form class=form _submit="addTeam reset">
  <div>
    <label for=name>Team Name</label>
    <input
        id=name
        name=name
        type=text
        $${when(!teams.length, "autofocus")}
        _change=clearAutoFocus
        required>
  </div>
  <div>
    <label for=year>Year</label>
    <input id=year name=year type=text required value="${new Date().getFullYear()}">
  </div>
  <button>Save</button>
</form>`;
};

// The first visit: what the app is for and the steps to a first match. It
// goes once a team is added (the post sends an empty #noTeams).
function welcomeView(loggedIn: boolean) {
  return html`
<section id=noTeams class=welcome>
    <p><strong>Welcome!</strong> This app helps you run your games from the
    sideline: who's on the field, where they're playing, how long they've
    been on and the score, so every player gets their share of time.</p>
    <p>Getting set up takes a few minutes:</p>
    <ol>
        <li><strong>Make a team</strong>, just below.</li>
        <li><strong>Add players</strong> to its roster.</li>
        <li><strong>Set up a formation</strong>: the positions on the field.</li>
        <li><strong>Add a game</strong> to the schedule.</li>
        <li>On game day, <strong>open the game and run the match</strong>.</li>
    </ol>
    <p>The app walks you through each step. Everything is saved on this
    device and works without a connection.</p>
    $${loggedIn ? "" : loginTip()}
</section>`;
}

function loginTip() {
  return html`
    <p>
      <a href="/login">Log in</a> to back your teams up, use them on your other devices, or share a team
      with another coach. Got an invite link from a coach? Open it to join their team.
    </p>
  `;
}

// A team's soonest game today or later.
function nextGame(team: Team): Game | undefined {
  let today = todayDateString();
  return [...team.games]
    .filter((x) => x.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""))[0];
}

// The teams' cards, each with its next setup step.
async function teamViews(teams: Team[]) {
  let steps = await Promise.all(teams.map(nextSetupStepFor));
  return teams.map((team, i) => getTeamView(team, steps[i]));
}

function getTeamView(team: Team, step: SetupStep | undefined) {
  let teamId = team.id;
  let next = nextGame(team);
  return html`
    <li class=team-card>
        <a class=team-name href="/web/players?teamId=${teamId}">${team.name} - ${team.year}$${when(
          isSharedTeamId(teamId),
          html` <span class="badge">Shared</span>`,
        )}</a>
        $${
          next
            ? html`<p class=team-next>Next:
                <a href="/web/match?teamId=${teamId}&gameId=${next.id}">${formatGameDate(next.date)}$${when(next.time, (time) => ` · ${formatGameTime(time)}`)} vs ${next.opponent}</a></p>`
            : html`
                <p class="team-next team-next-none">No upcoming games</p>
              `
        }
        $${when(
          step,
          (step) =>
            html`<p class=team-setup>Next step: <a href="${step.url}">${step.title}</a></p>`,
        )}
        <a href="/web/games?teamId=${teamId}">Games</a>
    </li>`;
}

export default {
  async render() {
    return { main: await render(), nav: teamsNav(), title: "Teams" };
  },

  actions: {
    async addTeam({ data }) {
      let d = await validateObject(data, dataTeamNameYearValidator);
      let team = await teamsCreate(d);
      await append("teams", getTeamView(team, await nextSetupStepFor(team)));
      remove("noTeams");
      return "Saved!";
    },

    // "Show all teams": adds the inactive ones.
    async all({ ev }) {
      ev.preventDefault();
      let { teams } = await teamGetAll("inactive");
      await append("teams", ...(await teamViews(teams)));
      remove("allTeams", "noTeams");
    },
  },
} satisfies Page;
