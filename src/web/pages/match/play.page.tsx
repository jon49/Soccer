// The match play view (/web/match?handler=play), full screen: the score, the
// clock, the field and the bench. A coach taps a player, then where they go
// (match-select.js); each tap saves and the view reads the match again.
import type { GameState, PlayerGame, TeamId } from "../../data/db.js";
import { Page, type LoadContext } from "../../app/page.js";
import { confirmed } from "../../app/form.js";
import { Component } from "../../app/runtime.js";
import { syncTimers } from "./game-timer.js";
import { matchSelect } from "./match-select.js";
import "../../css/match.css";
import {
  GameTimeCalculator,
  PlayerGameTimeCalculator,
  PlayerStateView,
  isInPlayPlayer,
  isOnDeckPlayer,
} from "./shared.js";
import { swapAll } from "./player-swap.js";
import targetPosition from "./player-target-position.js";
import {
  adjustPoints,
  applyInPlayerOut,
  applyOnDeckPlayerOut,
  endInPlayPlayers,
  isValidPointsValue,
  pauseInPlayPlayers,
  startInPlayPlayers,
  takeBackPointsError,
} from "./match-page-logic.js";
import { playModel, type Model, type Row } from "./play-model.js";
import { gameStateGet, gameStateSave, teamGet } from "../../data/repo-team.js";
import { playerGameAllGet, playerGameSave, statIds } from "../../data/repo-player-game.js";
import { publishTeamSchedule } from "../../data/repo-schedule.js";
import { queryTeamIdGameIdValidator } from "../../data/validators.js";
import { validateObject } from "promise-validation";
import {
  reject,
  createIdNumber,
  createPositiveWholeNumber,
  maybe,
  required,
} from "../../data/validation.js";

const queryTeamGamePlayerValidator = {
  ...queryTeamIdGameIdValidator,
  playerId: createIdNumber("Query Player Id"),
};

const queryPositionUpdateValidator = {
  ...queryTeamIdGameIdValidator,
  playerId: createIdNumber("Player ID"),
  position: createPositiveWholeNumber("Position"),
};

const queryScorePointValidator = {
  ...queryTeamIdGameIdValidator,
  playerId: maybe(createIdNumber("Player ID")),
  points: maybe(createPositiveWholeNumber("Points")),
};

// What match-select.js says a tap is about: { playerId, position, points }.
type Params = Record<string, string>;

// A handler run from the markup gets the event; from match-select.js, its
// params.
function paramsOf(x: unknown): Params {
  return x && !(x instanceof Event) ? (x as Params) : {};
}

async function inPlayerOut(state: PlayerStateView, playerId: number) {
  let [player, gameState] = await Promise.all([state.playerGame(playerId), state.gameState()]);
  let gameCalc = new GameTimeCalculator(gameState);
  applyInPlayerOut(player, gameCalc);
  await new PlayerGameTimeCalculator(player, gameCalc).save(state.teamId);
}

async function onDeckPlayerOut(state: PlayerStateView, playerId: number) {
  let player = await state.playerGame(playerId);
  applyOnDeckPlayerOut(player);
  await playerGameSave(state.teamId, player);
}

// Credits `playerId` with `points` scored (negative takes them back), on
// their Goal stat and on the team's score.
async function addGoal(state: PlayerStateView, playerId: number, points: number) {
  let [player, gameState] = await Promise.all([state.playerGame(playerId), state.gameState()]);
  let goal = player.stats.find((x) => x.statId === statIds.Goal);
  if (!goal) player.stats.push((goal = { statId: statIds.Goal, count: 0 }));
  goal.count += points;
  gameState.points += points;
  await gameStateSave(state.teamId, gameState);
  await playerGameSave(state.teamId, player);
}

// A line of the field. Each position is a tap target for the selected player
// (see match-select.js); the player buttons in it select that player.
class FieldRow extends Component<{ row: Row }> {
  render() {
    return (
      <div style="--grid-item-width: 6.5em;" class="grid grid-center pb-1">
        {this.props.row.cells.map((cell) => (
          <div
            key={cell.position}
            id={`in-player-${cell.position}`}
            class={
              cell.player
                ? "player-card"
                : cell.next
                  ? "player-card is-queued"
                  : "player-card is-empty"
            }
            data-position={cell.position}
          >
            {cell.player && (
              <button
                type="button"
                class="player-main game-shader"
                data-player-id={cell.player.playerId}
                data-status="inPlay"
              >
                <span class="player-name">
                  {cell.player.name}
                  {cell.player.sub ? " " : ""}
                  {cell.player.sub && <small class="sub-mark">sub</small>}
                </span>
                <span
                  id={`in-player-${cell.position}-timer`}
                  class="player-time"
                  data-timer
                  data-start={cell.player.start}
                  data-total={cell.player.total}
                  data-game-total={cell.player.gameTotal}
                  data-game-start={cell.player.gameStart}
                  data-fair-share={this.props.row.clock.fairShare}
                  data-shade-scale={this.props.row.clock.shadeScale}
                  data-highlight-stale={this.props.row.clock.staleAfter != null}
                  data-stale-after={this.props.row.clock.staleAfter}
                  data-static={!this.props.row.clock.inPlay}
                >
                  00:00
                </span>
                <span class="stint-bar"></span>
              </button>
            )}
            {!cell.player && cell.next && <span class="position-name">{cell.name}</span>}
            {!cell.player && !cell.next ? cell.name : ""}
            {cell.next && (
              <button
                type="button"
                class="player-next"
                data-player-id={cell.next.playerId}
                data-status="onDeck"
              >
                {cell.player ? `↔ ${cell.next.name} next` : `${cell.next.name} queued`}
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }
}

interface Props {
  teamId: TeamId;
  gameId: number;
  model: Model;
}

export default class Play extends Page<Props> {
  bare = true;
  m = this.props.model;
  // A queued player is selected: Swap swaps just them.
  queuedSelected = false;
  root!: HTMLDivElement;
  stopSelect?: () => void;

  static async load({ query }: LoadContext): Promise<Props> {
    let { teamId, gameId } = await validateObject(query, queryTeamIdGameIdValidator);
    return { teamId, gameId, model: await playModel(teamId, gameId) };
  }

  title() {
    return "Match";
  }

  onMount() {
    this.stopSelect = matchSelect(this);
    syncTimers(this.root);
  }

  onDestroy() {
    this.stopSelect?.();
  }

  update() {
    super.update();
    // The clocks show what changed now, not on their next tick.
    if (this.root) syncTimers(this.root);
  }

  // After a sync brought new data: the play view keeps its selection.
  async refresh() {
    await this.reload();
    this.update();
    return true;
  }

  // The match as it now is, after a tap saved. The tap shows no "Saved!":
  // one on every tap would get in the way.
  async reload() {
    this.m = await playModel(this.props.teamId, this.props.gameId);
  }

  setQueuedSelected(selected: boolean) {
    if (selected === this.queuedSelected) return;
    this.queuedSelected = selected;
    this.update();
  }

  ids() {
    return { teamId: String(this.props.teamId), gameId: String(this.props.gameId) };
  }

  state() {
    return new PlayerStateView(this.props.teamId, this.props.gameId);
  }

  // The opponent's score, after changing it by `delta`.
  async opponentPoints(delta: 1 | -1) {
    let gameState = await this.state().gameState();
    let points = adjustPoints(gameState.opponentPoints, delta);
    if (!isValidPointsValue(points)) return reject("Points cannot be negative!");
    gameState.opponentPoints = points;
    await gameStateSave(this.props.teamId, gameState);
    await this.reload();
  }

  oPointsIncPlay() {
    return this.opponentPoints(1);
  }

  // Holding the opponent's score.
  oPointsDecPlay() {
    return this.opponentPoints(-1);
  }

  // Starts, pauses or ends the game clock (`update`) and moves every in-play
  // player's clock with it (`updatePlayers`, which returns the players it
  // changed), then saves both.
  async changeGameClock(
    update: (gameState: GameState, calc: GameTimeCalculator) => void,
    updatePlayers: (players: PlayerGame[], calc: GameTimeCalculator) => PlayerGame[],
  ) {
    let { teamId, gameId } = this.props;
    let team = await teamGet(teamId);
    await required(
      team.games.find((x) => x.id === gameId),
      `Could not find game! ${gameId}`,
    );
    let gameState = await gameStateGet(teamId, gameId);
    let calc = new GameTimeCalculator(gameState);
    update(gameState, calc);
    await gameStateSave(teamId, gameState);

    let players = await playerGameAllGet(
      teamId,
      gameId,
      team.players.map((x) => x.id),
    );
    await Promise.all(
      updatePlayers(players, calc).map((player) =>
        new PlayerGameTimeCalculator(player, calc).save(teamId),
      ),
    );
    return team;
  }

  // A queued player, then their spot (or Swap): just them.
  async swap(params: Params) {
    let query = { ...this.ids(), ...params };
    await validateObject(query, queryTeamGamePlayerValidator);
    await swapAll(query);
    await this.reload();
  }

  async swapAll() {
    await swapAll(this.ids());
    await this.reload();
  }

  async allOut(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    let state = this.state();
    let [inPlayPlayers, onDeckPlayers] = await Promise.all([
      state.inPlayPlayers(),
      state.onDeckPlayers(),
    ]);
    await Promise.all([
      ...inPlayPlayers.map((player) => inPlayerOut(state, player.playerId)),
      ...onDeckPlayers
        .filter((x) => x.status.targetPosition != null)
        .map((player) => onDeckPlayerOut(state, player.playerId)),
    ]);
    await this.reload();
  }

  async updateUserPosition(params: Params) {
    let query = { ...this.ids(), ...params };
    let o = await validateObject(query, queryPositionUpdateValidator);
    await targetPosition(query, o.position);
    await this.reload();
  }

  async playerNowOut(params: Params) {
    let { playerId } = await validateObject(
      { ...this.ids(), ...params },
      queryTeamGamePlayerValidator,
    );
    await inPlayerOut(this.state(), playerId);
    await this.reload();
  }

  // From anywhere straight to not playing: take them out first, the same as
  // the Out / Cancel actions, so gameTime has no open interval left behind.
  async playerNotPlaying(params: Params) {
    let { teamId, gameId, playerId } = await validateObject(
      { ...this.ids(), ...params },
      queryTeamGamePlayerValidator,
    );
    let state = this.state();
    let current = await state.playerGame(playerId);
    if (isInPlayPlayer(current)) {
      await inPlayerOut(state, playerId);
    } else if (isOnDeckPlayer(current)) {
      await onDeckPlayerOut(state, playerId);
    }
    let [player] = await playerGameAllGet(teamId, gameId, [playerId]);
    player.status = { _: "notPlaying" };
    await playerGameSave(teamId, player);
    await this.reload();
  }

  async cancelOnDeck(params: Params) {
    let { playerId } = await validateObject(
      { ...this.ids(), ...params },
      queryTeamGamePlayerValidator,
    );
    await onDeckPlayerOut(this.state(), playerId);
    await this.reload();
  }

  // A not-playing player, back on the bench.
  async backIn(_: Event, el: HTMLElement) {
    let { teamId, gameId, playerId } = await validateObject(
      { ...this.ids(), playerId: el.dataset.backIn },
      queryTeamGamePlayerValidator,
    );
    let [player] = await playerGameAllGet(teamId, gameId, [playerId]);
    player.status = { _: "out" };
    await playerGameSave(teamId, player);
    await this.reload();
  }

  async startGame() {
    await this.changeGameClock((gameState, calc) => {
      gameState.status = "play";
      calc.start();
    }, startInPlayPlayers);
    await this.reload();
  }

  async pauseGame() {
    await this.changeGameClock((gameState, calc) => {
      gameState.status = "paused";
      calc.end();
    }, pauseInPlayPlayers);
    await this.reload();
  }

  async endGame(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    let now = Date.now();
    let team = await this.changeGameClock(
      (gameState, calc) => {
        gameState.status = "ended";
        calc.end(now);
      },
      (players, calc) => endInPlayPlayers(players, calc, now),
    );

    // Keep an already-shared schedule current with the final score. Ending the
    // game must still succeed if this fails (e.g. offline at the field).
    let message: string | undefined;
    if (team.scheduleFileId) {
      try {
        await publishTeamSchedule(team);
      } catch (e: any) {
        message = `Game ended, but the schedule was not republished: ${e?.message ?? e}`;
      }
    }
    await this.reload();
    return message;
  }

  async restartGame(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    let { teamId, gameId } = this.props;
    let gameState = await gameStateGet(teamId, gameId);
    gameState.status = "paused";
    await gameStateSave(teamId, gameState);
    await this.reload();
  }

  // The score: credit the goal to a player, or with no player just add to
  // the team's score.
  async scorePoint(x?: Params | Event) {
    let { teamId, playerId, points } = await validateObject(
      { ...this.ids(), ...paramsOf(x) },
      queryScorePointValidator,
    );
    let state = this.state();
    if (playerId) {
      await addGoal(state, playerId, points ?? 1);
    } else {
      let gameState = await state.gameState();
      gameState.points += points ?? 1;
      await gameStateSave(teamId, gameState);
    }
    await this.reload();
  }

  // Holding the score takes points back: from the scorer when one was picked
  // (Goal stat on), otherwise just from the team's score.
  async removePoint(params: Params) {
    let {
      teamId,
      playerId,
      points = 1,
    } = await validateObject({ ...this.ids(), ...params }, queryScorePointValidator);
    let state = this.state();
    let gameState = await state.gameState();
    if (playerId) {
      let [player, { name }] = await Promise.all([
        state.playerGame(playerId),
        state.player(playerId),
      ]);
      let goals = player.stats.find((x) => x.statId === statIds.Goal)?.count ?? 0;
      let error = takeBackPointsError(points, gameState.points, { name, goals });
      if (error) return reject(error);
      await addGoal(state, playerId, -points);
    } else {
      let error = takeBackPointsError(points, gameState.points);
      if (error) return reject(error);
      gameState.points -= points;
      await gameStateSave(teamId, gameState);
    }
    await this.reload();
  }

  benchCount() {
    return this.m.onDeck.length + this.m.out.length;
  }

  render() {
    return (
      <div id="matchPlay" ref={this.root}>
        <header class="match-bar">
          <a class="match-back" href={`?${this.m.query}`} aria-label="Back to game">
            &lsaquo;
          </a>
          {this.m.creditScorer ? (
            <button
              type="button"
              class="score"
              data-status="score"
              aria-label={`Our points ${this.m.points}. Tap, then tap the scorer. Press and hold to take a goal back.`}
            >
              <span class="score-label" aria-hidden="true">
                Us
              </span>
              <span class="score-value">{this.m.points}</span>
            </button>
          ) : (
            <button
              type="button"
              class="score"
              onclick={this.scorePoint}
              aria-label={`Our points ${this.m.points}. Press and hold to take a point back.`}
            >
              <span class="score-label" aria-hidden="true">
                Us
              </span>
              <span class="score-value">{this.m.points}</span>
            </button>
          )}
          <span aria-hidden="true">&ndash;</span>
          <button
            id="opponentPoints"
            type="button"
            class="score score-them"
            onclick={this.oPointsIncPlay}
            aria-label={`Opponent points ${this.m.opponentPoints}. Press and hold to take a point back.`}
          >
            <span class="score-label" aria-hidden="true">
              Them
            </span>
            <span class="score-value">{this.m.opponentPoints}</span>
          </button>

          {/* Tapping the clock starts or pauses the game. */}
          {this.m.status === "ended" && (
            <span class="match-clock">
              <span id="gameTimer" data-timer data-static data-total={this.m.clock.total}>
                00:00
              </span>
            </span>
          )}
          {this.m.status === "play" && (
            <button
              id="gameStatus"
              type="button"
              class="match-clock"
              onclick={this.pauseGame}
              aria-label="Pause the game"
            >
              <span
                id="gameTimer"
                data-timer
                data-start={this.m.clock.start}
                data-total={this.m.clock.total}
              >
                00:00
              </span>
              <small>tap to pause</small>
            </button>
          )}
          {this.m.status === "paused" && (
            <button
              id="gameStatus"
              type="button"
              class="match-clock"
              onclick={this.startGame}
              aria-label="Start the game"
            >
              <span id="gameTimer" data-timer data-flash data-start={this.m.clock.start}>
                00:00
              </span>
              <small>tap to start</small>
            </button>
          )}
          {this.m.queued > 0 && (
            <button type="button" class="swap-all" onclick={this.swapAll}>
              {this.queuedSelected ? "Swap" : `Swap ${this.m.queued}`}
            </button>
          )}
          <button
            type="button"
            class="match-end bench-toggle"
            data-bench-toggle
            aria-controls="matchBench"
            aria-expanded="true"
          >
            Bench ({this.benchCount()})
          </button>
          {this.m.status === "ended" ? (
            <button
              type="button"
              class="match-end"
              onclick={this.restartGame}
              data-confirm="Are you sure you would like to restart the game?"
            >
              Restart
            </button>
          ) : (
            <button
              type="button"
              class="match-end"
              onclick={this.endGame}
              data-confirm="Are you sure you would like to end the game?"
            >
              End
            </button>
          )}
          <button
            type="button"
            class="match-end help-button"
            popovertarget="pageHelp"
            title="How to run the match"
            aria-label="How to run the match"
          >
            ?
          </button>
        </header>

        {/* How to run the match, opened by the ? after End. */}
        <div id="pageHelp" class="help-popover" popover="" aria-labelledby="pageHelpTitle">
          <div class="help-popover-head">
            <h2 id="pageHelpTitle">How to run the match</h2>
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
            <ul>
              <li>
                <strong>Put a player on:</strong> tap them on the bench, then tap a position on the
                field. They wait there as <em>next</em> until you tap <strong>Swap</strong> at the
                top, which puts everyone waiting on at once. To bring on just one, tap their{" "}
                <em>next</em> name, then their spot.
              </li>
              <li>
                <strong>Start or pause:</strong> tap the clock. Each player's time on the field runs
                with it.
              </li>
              <li>
                <strong>Move a player:</strong> tap them, then another position. If someone is
                there, the two trade places.
              </li>
              <li>
                <strong>Take a player off:</strong> tap them, then <strong>Bench</strong>.{" "}
                <strong>Not playing</strong> is for anyone sitting out the whole game.
              </li>
              <li>
                <strong>Score:</strong>{" "}
                {this.m.creditScorer ? (
                  <span>
                    tap <strong>Us</strong>, then the player who scored, or{" "}
                    <strong>No scorer</strong>.
                  </span>
                ) : (
                  <span>
                    tap <strong>Us</strong> or <strong>Them</strong>.
                  </span>
                )}{" "}
                Press and hold a score to take a point back.
              </li>
              <li>
                <strong>Playing time:</strong> each player shows their time in this game. A player's
                button changes shade as they play more than an even share, so you can see who's due
                a rest. The bar under a player on the field changes as they stay on without a break:
                at half the limit and again at the limit (8 minutes, unless changed under Stats,
                Edit).
              </li>
              <li>
                <strong>End</strong> stops the game and everyone's clock. Tap{" "}
                <strong>&lsaquo;</strong> to go back to the game's page.
              </li>
            </ul>
          </div>
        </div>

        <div class="match-body">
          <section class="match-field pitch" aria-label="On field">
            {this.m.rows.map((row) => (
              <FieldRow key={row.key} row={row} />
            ))}
          </section>

          <aside id="matchBench" class="match-bench">
            <div class="match-targets">
              <p class="score-hint unscore-only">Take back a goal: tap who scored it.</p>
              <button type="button" class="drop-target" data-target="bench">
                Bench
              </button>
              <button type="button" class="drop-target" data-target="notPlaying">
                Not playing
              </button>
              <button type="button" class="drop-target score-only" data-target="noScorer">
                No scorer
              </button>
              {this.m.basketballMode && (
                <div class="score-points score-only" role="radiogroup" aria-label="Points">
                  <label>
                    <input type="radio" name="scorePoints" value="1" /> 1
                  </label>
                  <label>
                    <input type="radio" name="scorePoints" value="2" checked /> 2
                  </label>
                  <label>
                    <input type="radio" name="scorePoints" value="3" /> 3
                  </label>
                </div>
              )}
            </div>
            <div class="match-bench-head">
              <h2>Bench ({this.benchCount()})</h2>
              {(this.m.onField > 0 || this.m.queued > 0) && (
                <button
                  type="button"
                  class="condense-padding match-end"
                  onclick={this.allOut}
                  data-confirm="Are you sure you want to take all players out?"
                >
                  All Out
                </button>
              )}
            </div>

            <div class="bench-scroll">
              <ul id="onDeckList" class="bench-list">
                {this.m.onDeck.map((player) => (
                  <li key={player.playerId} id={`on-deck-${player.playerId}`}>
                    <button
                      type="button"
                      class="bench-item"
                      data-player-id={player.playerId}
                      data-status="onDeck"
                    >
                      <span class="player-name">
                        {player.name}
                        {player.number ? ` ${player.number}` : ""}
                        {player.sub ? " " : ""}
                        {player.sub && <small class="sub-mark">sub</small>}
                      </span>
                      <span class="tag">on deck</span>
                    </button>
                  </li>
                ))}
              </ul>
              <ul id="outPlayersList" class="bench-list">
                {this.m.out.map((player) => (
                  <li key={player.playerId} id={`outPlayer${player.playerId}`}>
                    <button
                      type="button"
                      class="bench-item game-shader"
                      data-player-id={player.playerId}
                      data-status="out"
                    >
                      <span class="player-name">
                        {player.name} {player.number ?? ""}
                        {player.sub ? " " : ""}
                        {player.sub && <small class="sub-mark">sub</small>}
                      </span>
                      <span
                        id={`outPlayer${player.playerId}-timer`}
                        class="player-time"
                        data-timer
                        data-total={player.total}
                        data-game-total={player.gameTotal}
                        data-game-start={player.gameStart}
                        data-fair-share={this.m.fairShare}
                        data-shade-scale={this.m.shadeScale}
                        data-static
                      >
                        00:00
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              {this.m.notPlaying.length > 0 && (
                <details>
                  <summary>Not playing ({this.m.notPlaying.length})</summary>
                  <ul id="notPlayingList" class="bench-list">
                    {this.m.notPlaying.map((player) => (
                      <li key={player.playerId} id={`not-playing-${player.playerId}`}>
                        <button
                          type="button"
                          class="bench-item game-shader"
                          onclick={this.backIn}
                          data-back-in={player.playerId}
                          aria-label={`Place ${player.name} back on the bench.`}
                        >
                          <span class="player-name">
                            {player.name} {player.number ?? ""}
                            {player.sub ? " " : ""}
                            {player.sub && <small class="sub-mark">sub</small>}
                          </span>
                          <span
                            id={`not-playing-${player.playerId}-timer`}
                            class="player-time"
                            data-timer
                            data-total={player.total}
                            data-game-total={player.gameTotal}
                            data-game-start={player.gameStart}
                            data-static
                          >
                            00:00
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }
}
