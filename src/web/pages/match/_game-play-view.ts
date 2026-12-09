import { PlayerStateView } from "./shared.js";
import { gameStatusText } from "./match-page-logic.js";
import html from "html-template-tag-stream";
import { formatGameDate, formatGameTime, when } from "../../data/utils.js";
import { helpView, setupGuideView } from "../_help-views.js";
import { teamGet } from "../../data/repo-team.js";
import { playerGameAllGet, statIds } from "../../data/repo-player-game.js";
import { pointsLabel, scorersByGame } from "../schedule-html.js";

// Who scored the team's points, from each player's Goal stat. Points not
// credited to a player (the Goal stat was off) are "Other", so it adds up to
// the score.
async function scorersView(state: PlayerStateView, points: number) {
  let team = await teamGet(state.teamId);
  let playerGames = await playerGameAllGet(
    state.teamId,
    state.gameId,
    team.players.map((x) => x.id),
  );
  let goals = playerGames.map((x) => ({
    gameId: state.gameId,
    playerId: x.playerId,
    points: x.stats.find((s) => s.statId === statIds.Goal)?.count ?? 0,
  }));
  let scorers = scorersByGame(team, goals).get(state.gameId) ?? [];
  let other = points - scorers.reduce((acc, x) => acc + x.points, 0);
  return html`
<div id=scorers class=help-popover popover aria-labelledby=scorersTitle>
    <div class=help-popover-head>
        <h2 id=scorersTitle>${team.name} scorers</h2>
        <button type=button class=condense-padding popovertarget=scorers popovertargetaction=hide>Close</button>
    </div>
    <ul class=list>
        ${scorers.map((x) => html`<li><span>${x.name}</span><span>${pointsLabel(x.points, team.basketballMode)}</span></li>`)}
        ${when(other > 0, () => html`<li><span>Other</span><span>${pointsLabel(other, team.basketballMode)}</span></li>`)}
    </ul>
</div>`;
}

export default async function render(query: any) {
  let state = await PlayerStateView.create(query),
    [notes, game, gameState, team, gameCalc] = await Promise.all([
      state.notes(),
      state.game(),
      state.gameState(),
      state.team(),
      state.gameCalc(),
    ]),
    queryTeamGame = state.queryTeamGame;

  return html`
<h2 class=game-title>${team.name} vs ${game.opponent}</h2>
<p class=game-details>
    <span>${formatGameDate(game.date)}</span>
    ${when(game.time, (time) => html`<span>${formatGameTime(time)}</span>`)}
    <span>${game.home ? "Home" : "Away"}</span>
    ${when(game.location, (location) => html`<span>${location}</span>`)}
    <span class=badge>${gameStatusText(gameState.status, gameCalc.total())}</span>
</p>

<p>
    <a href="?${queryTeamGame}&handler=play" role=button class="nc-button button-large">Open match</a>
</p>

${setupGuideView(team, "play")}

${helpView(
  html`
    <p>
      <strong>Open match</strong> is the screen you use during the game: it shows the field and the
      bench, runs the clock, and keeps the score. It also has its own help: the ? after End.
    </p>
    <p>
      The score below comes from the match; tap your team's points to see who scored.
      <strong>Notes</strong> save as you type, for anything you
      want to remember about the game.
    </p>
  `,
)}

<ul class=list>
    <li>
        <span>Points</span>
        <span>${
          gameState.points > 0
            ? html`<button type=button class="condense-padding" popovertarget=scorers aria-label="${gameState.points} points: who scored">${gameState.points}</button>`
            : gameState.points
        }</span>
    </li>
    <li><span>Opponent</span><span>${gameState.opponentPoints}</span></li>
</ul>
${when(gameState.points > 0, () => scorersView(state, gameState.points))}

<h3>Notes</h3>

<form _change=updateNote>
    <textarea name=notes>${notes}</textarea>
</form>

<section class=danger-zone>
    <h3>Delete game</h3>
    <p>Removes the game from the schedule, along with its score and every player's time and stats for it.</p>
    <button
        type=button
        class=danger
        data-confirm="Are you sure you would like to delete this game?"
        _click="confirm deleteGame"
        >Delete game</button>
</section>
`;
}
