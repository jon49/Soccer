import type {
  PlayerGameTime,
  InPlayPlayer,
  OnDeckPlayer,
  PlayerGame,
  PlayerGameStatus,
  OutPlayer,
  NotPlayingPlayer,
  GameTime,
  GameState,
} from "../../data/db.js";

export function tail<T>(xs: T[]): T {
  return xs.slice(-1)[0];
}

export function isInPlayPlayer(x: PlayerGame): x is PlayerGameStatus<InPlayPlayer> {
  return x.status?._ === "inPlay";
}

export function isOnDeckPlayer(x: PlayerGame): x is PlayerGameStatus<OnDeckPlayer> {
  return x.status?._ === "onDeck";
}

export function isOutPlayer(x: PlayerGame): x is PlayerGameStatus<OutPlayer> {
  return x?.status?._ === "out";
}

export function filterOutPlayers(x: PlayerGame): x is PlayerGameStatus<OutPlayer> {
  return !x.status || x.status?._ === "out";
}

export function filterNotPlayingPlayers(x: PlayerGame): x is PlayerGameStatus<NotPlayingPlayer> {
  return x.status?._ === "notPlaying";
}

export function getTotal(times: { start?: number; end?: number }[]) {
  return times.reduce((acc, { end, start }) => (end && start ? acc + end - start : acc), 0);
}

export function getCurrentTotal(times: { start?: number; end?: number }[]) {
  let total = getTotal(times);
  let t = tail(times);
  if (t && !t.end && t.start) {
    total += +new Date() - t.start;
  }
  return total;
}

// How long the game clock ran between `from` and `to`.
export function gameTimeBetween(
  times: { start?: number; end?: number }[],
  from: number,
  to: number,
) {
  return times.reduce((acc, { start, end }) => {
    if (!start) return acc;
    let overlap = Math.min(end ?? to, to) - Math.max(start, from);
    return overlap > 0 ? acc + overlap : acc;
  }, 0);
}

// A player whose next interval starts within this much game time of the last
// one ending stayed on the field: they moved to another position, or the game
// was paused. (The two ends are stamped a moment apart.)
export const STINT_GAP_MS = 1_000;

export class PlayerGameTimeCalculatorBase {
  times: PlayerGameTime[];
  player: PlayerGame;
  gameCalc: GameTimeCalculator;
  constructor(player: PlayerGame, gameCalc: GameTimeCalculator) {
    this.player = player;
    player.gameTime = player.gameTime || [];
    this.times = player.gameTime;
    this.gameCalc = gameCalc;
  }

  start() {
    let time = tail(this.times);
    if (!this.gameCalc.isGameOn()) {
      return;
    }
    if (!time || !time.position) {
      return;
    }
    if (time.end) {
      return;
    }
    time.start = +new Date();
  }

  end(now?: number) {
    let time = tail(this.times);
    if (!time?.start || time?.end) {
      return;
    }
    time.end = now || Date.now();
  }

  position(position: string) {
    let time = tail(this.times);
    if (time && !time.end && time.start) {
      this.end();
      this.times.push({
        position,
      });
      this.start();
      return;
    }
    if (time && !this.hasStarted()) {
      time.position = position;
      return;
    }
    this.times.push({
      position,
    });
  }

  playerOut() {
    if (!this.hasStarted()) {
      this.times.pop();
    } else {
      this.end();
    }
  }

  hasStarted() {
    return !!tail(this.times)?.start;
  }

  getLastStartTime() {
    return tail(this.times)?.start;
  }

  total() {
    return getTotal(this.times);
  }

  currentTotal() {
    return getCurrentTotal(this.times);
  }

  // The closed time of the player's current stint on the field: the run of
  // intervals at the end with no game time between them, so a move to another
  // position or a pause doesn't start a new stint, but coming back in from
  // the bench does. An interval still running isn't counted.
  stintTotal() {
    let times = this.times.filter((x) => x.start);
    let total = 0;
    for (let i = times.length - 1; i >= 0; i--) {
      let { start, end } = times[i];
      if (end) total += end - (start as number);
      let prev = times[i - 1];
      if (
        !prev?.end ||
        gameTimeBetween(this.gameCalc.times, prev.end, start as number) > STINT_GAP_MS
      ) {
        break;
      }
    }
    return total;
  }

  isGameOn() {
    return this.gameCalc.isGameOn();
  }

  currentPosition() {
    return tail(this.times)?.position;
  }
}

export class GameTimeCalculator {
  times: GameTime[];
  gameState: GameState;
  constructor(gameState: GameState) {
    if (!gameState) {
      throw new Error("Game state cannot be null!");
    }
    this.gameState = gameState;
    if (!gameState.gameTime) {
      gameState.gameTime = [];
    }
    this.times = gameState.gameTime;
  }

  start() {
    let time = tail(this.times);
    if (time && !time.end) {
      return;
    }
    this.times.push({
      start: Date.now(),
    });
  }

  end(now?: number) {
    let time = tail(this.times);
    if (!time || !time.start) {
      throw new Error("Cannot end time without starting!");
    }
    if (!time.end) {
      time.end = now || Date.now();
    }
  }

  isGameOn() {
    let time = tail(this.times);
    return !time?.end && time?.start;
  }

  getLastStartTime() {
    return tail(this.times)?.start;
  }

  getLastEndTime() {
    return tail(this.times)?.end;
  }

  total() {
    return getTotal(this.times);
  }

  currentTotal() {
    return getCurrentTotal(this.times);
  }
}
