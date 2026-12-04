// A game's page: when and where, the score, notes, and the way into the
// match play view (play.page.tsx, the same address with handler=play).
import type { Game, GameState, Team } from "../../data/db.js";
import { Page, type LoadContext } from "../../app/page.js";
import { confirmed, formData } from "../../app/form.js";
import { navigate } from "../../app/router.js";
import { GameTimeCalculator, PlayerStateView } from "./shared.js";
import {
  gameStatusText,
  resetGameStateForDeletedGame,
  resetPlayerForDeletedGame,
} from "./match-page-logic.js";
import { gameStateSave, saveGameNotes, teamSave } from "../../data/repo-team.js";
import { playerGameSave } from "../../data/repo-player-game.js";
import { formatGameDate, formatGameTime } from "../../data/utils.js";
import { createStringInfinity } from "../../data/validation.js";
import { queryTeamIdGameIdValidator } from "../../data/validators.js";
import { validateObject } from "promise-validation";
import { setupGuide, SetupGuide, type Guide } from "../_help.js";
import { teamNav } from "../_shared-views.js";

const dataNotesValidator = {
  notes: createStringInfinity("Notes"),
};

interface Props {
  team: Team;
  game: Game;
  gameState: GameState;
  notes: string;
  guide: Guide | null;
}

export default class Match extends Page<Props> {
  static async load({ query }: LoadContext): Promise<Props> {
    let state = await PlayerStateView.create(query);
    let [notes, game, gameState, team] = await Promise.all([
      state.notes(),
      state.game(),
      state.gameState(),
      state.team(),
    ]);
    return { team, game, gameState, notes: notes ?? "", guide: await setupGuide(team) };
  }

  title() {
    return `Match — ${this.props.team.name} VS ${this.props.game.opponent}`;
  }

  nav() {
    return teamNav(this.props.team.id);
  }

  query() {
    return `teamId=${this.props.team.id}&gameId=${this.props.game.id}`;
  }

  status() {
    let { gameState } = this.props;
    return gameStatusText(gameState.status, new GameTimeCalculator(gameState).total());
  }

  async updateNote(_: Event, form: HTMLFormElement) {
    let { notes } = await validateObject(formData(form), dataNotesValidator);
    await saveGameNotes(this.props.team.id, this.props.game.id, notes);
    return "Saved!";
  }

  async deleteGame(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    let { teamId, gameId } = await validateObject(
      { teamId: String(this.props.team.id), gameId: String(this.props.game.id) },
      queryTeamIdGameIdValidator,
    );
    let state = new PlayerStateView(teamId, gameId);
    let team = await state.team();
    let game = await state.game();
    let [players, gameState] = await Promise.all([state.gamePlayers(), state.gameState()]);
    team.games.splice(team.games.indexOf(game), 1);
    for (let player of players) {
      resetPlayerForDeletedGame(player);
      await playerGameSave(teamId, player);
    }
    // Clear and persist the live game-state so the deletion propagates via sync
    // (mirrors how player records are zeroed rather than removed).
    resetGameStateForDeletedGame(gameState);
    await gameStateSave(teamId, gameState);
    await teamSave(team);

    await navigate(`/web/games?teamId=${teamId}`, { replace: true });
    return "Saved!";
  }

  render() {
    return (
      <>
        <h2 class="game-title">
          {this.props.team.name} vs {this.props.game.opponent}
        </h2>
        <p class="game-details">
          <span>{formatGameDate(this.props.game.date)}</span>
          {this.props.game.time && <span>{formatGameTime(this.props.game.time)}</span>}
          <span>{this.props.game.home ? "Home" : "Away"}</span>
          {this.props.game.location && <span>{this.props.game.location}</span>}
          <span class="badge">{this.status()}</span>
        </p>

        <p>
          <a href={`?${this.query()}&handler=play`} role="button" class="nc-button button-large">
            Open match
          </a>
        </p>

        <SetupGuide page="play" guide={this.props.guide} />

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
              <strong>Open match</strong> is the screen you use during the game: it shows the field
              and the bench, runs the clock, and keeps the score. It also has its own help: the ?
              after End.
            </p>
            <p>
              The score below comes from the match. <strong>Notes</strong> save as you type, for
              anything you want to remember about the game.
            </p>
          </div>
        </div>

        <ul class="list">
          <li>
            <span>Points</span>
            <span>{this.props.gameState.points}</span>
          </li>
          <li>
            <span>Opponent</span>
            <span>{this.props.gameState.opponentPoints}</span>
          </li>
        </ul>

        <h3>Notes</h3>

        <form onchange={this.updateNote}>
          <textarea name="notes" value={this.props.notes}></textarea>
        </form>

        <section class="danger-zone">
          <h3>Delete game</h3>
          <p>
            Removes the game from the schedule, along with its score and every player's time and
            stats for it.
          </p>
          <button
            type="button"
            class="danger"
            data-confirm="Are you sure you would like to delete this game?"
            onclick={this.deleteGame}
          >
            Delete game
          </button>
        </section>
      </>
    );
  }
}
