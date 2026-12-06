// A game's page: when and where, the score, notes, and the way into the
// match play view (play.page.tsx, the same address with handler=play).
import type { Game, GameState, Team } from "../../data/db.js";
import { definePage, type LoadContext, type PageProps } from "../../app/page.js";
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
import { setupGuide, SetupGuide, type Guide, Help } from "../_help.js";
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

async function load({ query }: LoadContext): Promise<Props> {
  let state = await PlayerStateView.create(query);
  let [notes, game, gameState, team] = await Promise.all([
    state.notes(),
    state.game(),
    state.gameState(),
    state.team(),
  ]);
  return { team, game, gameState, notes: notes ?? "", guide: await setupGuide(team) };
}

function Match(props: PageProps<Props>) {
  function query() {
    return `teamId=${props.team.id}&gameId=${props.game.id}`;
  }

  function status() {
    let { gameState } = props;
    return gameStatusText(gameState.status, new GameTimeCalculator(gameState).total());
  }

  async function updateNote(_: Event, form: HTMLFormElement) {
    let { notes } = await validateObject(formData(form), dataNotesValidator);
    await saveGameNotes(props.team.id, props.game.id, notes);
    return "Saved!";
  }

  async function deleteGame(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    let { teamId, gameId } = await validateObject(
      { teamId: String(props.team.id), gameId: String(props.game.id) },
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

  return (
    <>
      <h2 class="game-title">
        {props.team.name} vs {props.game.opponent}
      </h2>
      <p class="game-details">
        <span>{formatGameDate(props.game.date)}</span>
        {props.game.time && <span>{formatGameTime(props.game.time)}</span>}
        <span>{props.game.home ? "Home" : "Away"}</span>
        {props.game.location && <span>{props.game.location}</span>}
        <span class="badge">{status()}</span>
      </p>

      <p>
        <a href={`?${query()}&handler=play`} role="button" class="nc-button button-large">
          Open match
        </a>
      </p>

      <SetupGuide page="play" guide={props.guide} />

      <Help>
        <p>
          <strong>Open match</strong> is the screen you use during the game: it shows the field and
          the bench, runs the clock, and keeps the score. It also has its own help: the ? after End.
        </p>
        <p>
          The score below comes from the match. <strong>Notes</strong> save as you type, for
          anything you want to remember about the game.
        </p>
      </Help>

      <ul class="list">
        <li>
          <span>Points</span>
          <span>{props.gameState.points}</span>
        </li>
        <li>
          <span>Opponent</span>
          <span>{props.gameState.opponentPoints}</span>
        </li>
      </ul>

      <h3>Notes</h3>

      <form onchange={updateNote}>
        <textarea name="notes" value={props.notes}></textarea>
      </form>

      <section class="danger-zone">
        <h3>Delete game</h3>
        <p>
          Removes the game from the schedule, along with its score and every player's time and stats
          for it.
        </p>
        <button
          type="button"
          class="danger"
          data-confirm="Are you sure you would like to delete this game?"
          onclick={deleteGame}
        >
          Delete game
        </button>
      </section>
    </>
  );
}

export default definePage({
  load,
  title(props: Props) {
    return `Match — ${props.team.name} VS ${props.game.opponent}`;
  },
  nav(props: Props) {
    return teamNav(props.team.id);
  },
  view: Match,
});
