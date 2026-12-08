import type {
  InPlayPlayer,
  NotPlayingPlayer,
  OnDeckPlayer,
  OutPlayer,
  PlayerGame,
  PlayerGameStatus,
  PlayerStatus,
  Stat,
  Team,
  TeamPlayer,
  GameState,
  TeamId,
} from "../../data/db.js";
import {
  PlayerGameTimeCalculatorBase,
  GameTimeCalculator,
  filterOutPlayers,
  filterNotPlayingPlayers,
  isInPlayPlayer,
  isOnDeckPlayer,
  isOutPlayer,
} from "./state-logic.js";
import { fairShareRatio, staleAfterMs } from "./player-state-logic.js";
import { html } from "../../../../compiler/runtime.js";
import {
  playerGameAllGet,
  playerGameSave,
  positionGetAll,
  statsGetAll,
} from "../../data/repo-player-game.js";
import { teamGet, getGameNotes, gameStateGet } from "../../data/repo-team.js";
import { DbCache, when } from "../../data/utils.js";
import { required } from "../../data/validation.js";
import { queryTeamIdGameIdValidator } from "../../data/validators.js";
import { validateObject } from "promise-validation";

export { GameTimeCalculator, isInPlayPlayer, isOnDeckPlayer, isOutPlayer };

// Follows a sub's name wherever a match shows it.
export function subMark(player: TeamPlayer) {
  return when(player.sub, () => html` <small class="sub-mark">sub</small>`);
}

export class PlayerGameTimeCalculator extends PlayerGameTimeCalculatorBase {
  // The player's record, without what a view adds to it.
  record(): PlayerGame {
    return {
      playerId: this.player.playerId,
      gameId: this.player.gameId,
      gameTime: this.player.gameTime,
      _rev: this.player._rev,
      stats: this.player.stats,
      status: this.player.status,
    };
  }

  async save(teamId: TeamId) {
    await playerGameSave(teamId, this.record());
  }
}

export interface GamePlayerStatusView<T extends PlayerStatus>
  extends PlayerGameStatus<T>, TeamPlayer {
  calc: PlayerGameTimeCalculator;
}

export async function createPlayersView<T extends PlayerStatus>(
  filter: (playerGame: PlayerGame) => playerGame is PlayerGameStatus<T>,
  teamPlayers: TeamPlayer[],
  players: PlayerGame[],
  gameState: GameState,
): Promise<GamePlayerStatusView<T>[]> {
  let typedPlayers_ = players.filter(filter);
  let typedPlayers = await Promise.all(
    typedPlayers_.map(async (x) => {
      let calc = new PlayerGameTimeCalculator(x, new GameTimeCalculator(gameState));
      let player = await required(
        teamPlayers.find((y) => y.id === x.playerId),
        "Could not find player ID!",
      );
      return { ...player, calc, ...x };
    }),
  );
  return typedPlayers;
}

export const DEFAULT_STALE_AFTER_MINUTES = 8;

export class PlayerStateView {
  teamId: TeamId;
  gameId: number;
  #cache: DbCache;
  constructor(teamId: TeamId, gameId: number) {
    this.teamId = teamId;
    this.gameId = gameId;
    this.#cache = new DbCache();
  }

  async stats() {
    return this.#cache.get("stats", async () => await statsGetAll(this.teamId));
  }

  async team() {
    return this.#cache.get("team", async () => {
      let team = await teamGet(this.teamId);
      team.players = team.players.filter((x) => x.active);
      return team;
    });
  }

  async player(playerId: number) {
    return this.#cache.get(`player-${playerId}`, async () => {
      let team = await this.team();
      return required(
        team.players.find((x) => x.id === playerId),
        "Could not find player ID!",
      );
    });
  }

  async playerGame(playerId: number) {
    return this.#cache.get(`playerGame-${playerId}`, async () => {
      let gamePlayers = await this.gamePlayers();
      return required(
        gamePlayers.find((x) => x.playerId === playerId),
        "Could not find player game!",
      );
    });
  }

  async notes() {
    return this.#cache.get(
      "notes",
      async () => (await getGameNotes(this.teamId, this.gameId)).notes,
    );
  }

  async game() {
    return this.#cache.get("game", async () =>
      required(
        (await this.team()).games.find((x) => x.id === this.gameId),
        "Could not find game ID!",
      ),
    );
  }

  async gameState() {
    return this.#cache.get("gameState", async () => {
      await this.game(); // Could not find game ID!
      return gameStateGet(this.teamId, this.gameId);
    });
  }

  get queryTeamGame() {
    return `teamId=${this.teamId}&gameId=${this.gameId}`;
  }

  async gameCalc() {
    return this.#cache.get("gameCalc", async () => new GameTimeCalculator(await this.gameState()));
  }

  async isGameInPlay() {
    return this.#cache.get("isGameInPlay", async () => (await this.gameState()).status === "play");
  }

  async isGameEnded() {
    return this.#cache.get("isGameEnded", async () => (await this.gameState()).status === "ended");
  }

  async isGamePaused() {
    return this.#cache.get("isGamePaused", async () => {
      return (
        (await this.gameState()).status === "paused" ||
        (!(await this.isGameInPlay()) && !(await this.isGameEnded()))
      );
    });
  }

  async gamePlayers() {
    return this.#cache.get("gamePlayers", async () => {
      let team = await this.team();
      return await playerGameAllGet(
        this.teamId,
        this.gameId,
        team.players.map((x) => x.id),
      );
    });
  }

  async positions() {
    return this.#cache.get("positions", () => positionGetAll(this.teamId));
  }

  async players() {
    return this.#cache.get("players", async () => (await this.team()).players);
  }

  // The game's players with status T, each with their team details and
  // time calculator.
  #playersView<T extends PlayerStatus>(
    key: string,
    filter: (playerGame: PlayerGame) => playerGame is PlayerGameStatus<T>,
  ) {
    return this.#cache.get(key, async () =>
      createPlayersView(
        filter,
        await this.players(),
        await this.gamePlayers(),
        await this.gameState(),
      ),
    );
  }

  async inPlayPlayers() {
    return this.#playersView("inPlayPlayers", isInPlayPlayer);
  }

  async onDeckPlayers() {
    return this.#playersView("onDeckPlayers", isOnDeckPlayer);
  }

  async outPlayers() {
    return this.#cache.get("outPlayers", async () =>
      (await this.#playersView("outPlayersUnsorted", filterOutPlayers)).sort(
        (a, b) => a.calc.total() - b.calc.total(),
      ),
    );
  }

  async notPlayingPlayers() {
    return this.#playersView("notPlayingPlayers", filterNotPlayingPlayers);
  }

  /** Returns null when the highlight is disabled (team set it to 0 minutes). */
  async staleAfterMs() {
    return this.#cache.get("staleAfterMs", async () => {
      let team = await this.team();
      return staleAfterMs(team.staleAfterMinutes, DEFAULT_STALE_AFTER_MINUTES);
    });
  }

  // Each available player's even share of the game (see fairShareRatio).
  // Players marked not playing don't count.
  async fairShare() {
    return this.#cache.get("fairShare", async () => {
      let [inPlay, onDeck, out, { positions }] = await Promise.all([
        this.inPlayPlayers(),
        this.onDeckPlayers(),
        this.outPlayers(),
        this.positions(),
      ]);
      return fairShareRatio(positions.flat().length, inPlay.length + onDeck.length + out.length);
    });
  }

  // game-timer.js data for shading a player by how far past their fair share
  // they are: fully shaded once ahead by a whole stint (the team's stale
  // limit, or the default when that highlight is off).
  async fairShareAttrs() {
    let [fairShare, staleAfter] = await Promise.all([this.fairShare(), this.staleAfterMs()]);
    let scale = staleAfter ?? DEFAULT_STALE_AFTER_MINUTES * 60 * 1000;
    return `data-fair-share="${fairShare}" data-shade-scale="${scale}"`;
  }

  // Everything the play view shows, read before it's drawn.
  async playData(): Promise<PlayData> {
    let [
      team,
      { stats },
      { positions },
      gameCalc,
      isGameInPlay,
      isGameEnded,
      isGamePaused,
      inPlayPlayers,
      onDeckPlayers,
      outPlayers,
      notPlayingPlayers,
      staleAfterMs,
      fairShareAttrs,
    ] = await Promise.all([
      this.team(),
      this.stats(),
      this.positions(),
      this.gameCalc(),
      this.isGameInPlay(),
      this.isGameEnded(),
      this.isGamePaused(),
      this.inPlayPlayers(),
      this.onDeckPlayers(),
      this.outPlayers(),
      this.notPlayingPlayers(),
      this.staleAfterMs(),
      this.fairShareAttrs(),
    ]);
    return {
      queryTeamGame: this.queryTeamGame,
      team,
      stats,
      positions,
      gameCalc,
      isGameInPlay,
      isGameEnded,
      isGamePaused,
      inPlayPlayers,
      onDeckPlayers,
      outPlayers,
      notPlayingPlayers,
      staleAfterMs,
      fairShareAttrs,
    };
  }

  static async create(query: any) {
    let { teamId, gameId } = await validateObject(query, queryTeamIdGameIdValidator);
    return new PlayerStateView(teamId, gameId);
  }
}

export interface PlayData {
  queryTeamGame: string;
  team: Team;
  stats: Stat[];
  positions: string[][];
  gameCalc: GameTimeCalculator;
  isGameInPlay: boolean;
  isGameEnded: boolean;
  isGamePaused: boolean;
  inPlayPlayers: GamePlayerStatusView<InPlayPlayer>[];
  onDeckPlayers: GamePlayerStatusView<OnDeckPlayer>[];
  outPlayers: GamePlayerStatusView<OutPlayer>[];
  notPlayingPlayers: GamePlayerStatusView<NotPlayingPlayer>[];
  // Null when the team turned the highlight off.
  staleAfterMs: number | null;
  fairShareAttrs: string;
}

// The field: a row of cells for each line of the formation.
export function positionPlayersView(
  { inPlayPlayers, onDeckPlayers, positions }: PlayData,
  playerView: (o: PlayerViewProps) => string,
  { gridItemWidth }: { gridItemWidth?: string } = {},
) {
  let positionIndex = 0;
  let rows = "";
  for (let position of positions) {
    let cells = "";
    for (let positionName of position) {
      cells += playerView({
        player: inPlayPlayers.find((x) => positionIndex === x.status.position),
        playerOnDeck: onDeckPlayers.find((x) => positionIndex === x.status.targetPosition),
        positionIndex,
        positionName,
      });
      positionIndex++;
    }
    rows += html`<div $${when(gridItemWidth, (width) => `style="--grid-item-width: ${width};"`)}  class="grid grid-center pb-1">$${cells}</div>`;
  }
  return rows;
}

interface PlayerViewProps {
  player: GamePlayerStatusView<InPlayPlayer> | undefined;
  playerOnDeck: GamePlayerStatusView<OnDeckPlayer> | undefined;
  positionIndex: number;
  positionName: string;
}
