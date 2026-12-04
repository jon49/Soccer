// What the match play view (play.page.tsx) shows, read from the database: the
// score, the clock, the field and the bench. Read again after each tap.
import type { TeamId } from "../../data/db.js";
import { statIds } from "../../data/repo-player-game.js";
import { DEFAULT_STALE_AFTER_MINUTES, PlayerStateView } from "./shared.js";

// The data a player's clock runs from (game-timer.js): their time so far, and
// the game's, for the shade that shows they've played past their share.
export interface PlayerClock {
  start?: number;
  total: number;
  gameTotal: number;
  gameStart?: number;
}

interface Player {
  playerId: number;
  name: string;
  number?: number;
  sub?: boolean;
}

// A position on the field: who plays it, and who's queued for it.
export interface Cell {
  position: number;
  name: string;
  player?: Player & PlayerClock;
  next?: Player;
}

// What every player's clock on the field shares.
export interface FieldClock {
  inPlay: boolean;
  fairShare: number;
  shadeScale: number;
  // Null when the highlight is off (the team set it to 0 minutes).
  staleAfter: number | null;
}

// A line of the field. `key` is all of it, so a row is drawn again only when
// something in it changed.
export interface Row {
  key: string;
  cells: Cell[];
  clock: FieldClock;
}

export interface Model {
  query: string;
  points: number;
  opponentPoints: number;
  // With the Goal stat on, tapping the score selects it and the next player
  // tapped gets the goal (match-select.js); otherwise it just adds a point.
  creditScorer: boolean;
  basketballMode: boolean;
  status: "play" | "paused" | "ended";
  // The game's clock: running from `start` with `total` before it; paused,
  // flashing the time since `start`; or ended, `total`.
  clock: { start?: number; total?: number };
  // Queued for a position, waiting for Swap.
  queued: number;
  onField: number;
  rows: Row[];
  onDeck: Player[];
  out: (Player & PlayerClock)[];
  notPlaying: (Player & PlayerClock)[];
  fairShare: number;
  shadeScale: number;
}

function player({ playerId, name, number, sub }: Player): Player {
  return { playerId, name, number, sub };
}

export async function playModel(teamId: TeamId, gameId: number): Promise<Model> {
  let state = new PlayerStateView(teamId, gameId);
  let [
    inPlay,
    gameCalc,
    onDeck,
    out,
    notPlaying,
    isGameEnded,
    { stats },
    team,
    { positions },
    fairShare,
    staleAfter,
  ] = await Promise.all([
    state.inPlayPlayers(),
    state.gameCalc(),
    state.onDeckPlayers(),
    state.outPlayers(),
    state.notPlayingPlayers(),
    state.isGameEnded(),
    state.stats(),
    state.team(),
    state.positions(),
    state.fairShare(),
    state.staleAfterMs(),
  ]);
  let isGameInPlay = await state.isGameInPlay();
  let gameState = gameCalc.gameState;
  let gameStart = isGameInPlay ? gameCalc.getLastStartTime() : undefined;
  let shadeScale = staleAfter ?? DEFAULT_STALE_AFTER_MINUTES * 60 * 1000;

  let clock: FieldClock = { inPlay: isGameInPlay, fairShare, shadeScale, staleAfter };
  let index = 0;
  let rows = positions.map((names) => {
    let cells = names.map((name): Cell => {
      let position = index++;
      let p = inPlay.find((x) => x.status.position === position);
      let next = onDeck.find((x) => x.status.targetPosition === position);
      return {
        position,
        name,
        player: p && {
          ...player(p),
          start: p.calc.getLastStartTime(),
          total: p.calc.total(),
          gameTotal: p.calc.gameCalc.total(),
          gameStart,
        },
        next: next && player(next),
      };
    });
    return { key: JSON.stringify([cells, clock]), cells, clock };
  });

  let benchClock = (x: (typeof out)[number] | (typeof notPlaying)[number]) => ({
    ...player(x),
    total: x.calc.total(),
    gameTotal: x.calc.gameCalc.total(),
    gameStart,
  });

  return {
    query: state.queryTeamGame,
    points: gameState.points,
    opponentPoints: gameState.opponentPoints,
    creditScorer: !!stats.find((x) => x.id === statIds.Goal)?.active,
    basketballMode: !!team.basketballMode,
    status: isGameEnded ? "ended" : isGameInPlay ? "play" : "paused",
    clock: isGameEnded
      ? { total: gameCalc.total() }
      : isGameInPlay
        ? { start: gameCalc.getLastStartTime(), total: gameCalc.total() }
        : { start: gameCalc.getLastEndTime() },
    queued: onDeck.filter((x) => x.status.targetPosition != null).length,
    onField: inPlay.length,
    rows,
    onDeck: onDeck.filter((x) => x.status.targetPosition == null).map(player),
    out: out.map(benchClock),
    notPlaying: notPlaying.map(benchClock),
    fairShare,
    shadeScale,
  };
}
