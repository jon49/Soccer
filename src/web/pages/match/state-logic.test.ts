import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { GameState, PlayerGame } from "../../data/db.js";
import {
  tail,
  getTotal,
  getCurrentTotal,
  isInPlayPlayer,
  isOnDeckPlayer,
  isOutPlayer,
  filterOutPlayers,
  filterNotPlayingPlayers,
  GameTimeCalculator,
  PlayerGameTimeCalculatorBase,
  gameTimeBetween,
} from "./state-logic.js";

function makeGame(overrides: Partial<GameState> = {}): GameState {
  return {
    gameId: 1,
    points: 0,
    opponentPoints: 0,
    gameTime: [],
    _rev: 0,
    ...overrides,
  };
}

function makePlayerGame(overrides: Partial<PlayerGame> = {}): PlayerGame {
  return {
    _rev: 0,
    playerId: 1,
    gameId: 1,
    stats: [],
    gameTime: [],
    ...overrides,
  };
}

describe("tail", () => {
  it("returns the last element of an array", () => {
    assert.equal(tail([1, 2, 3]), 3);
  });

  it("returns undefined for an empty array", () => {
    assert.equal(tail([]), undefined);
  });
});

describe("getTotal", () => {
  it("returns 0 when empty", () => {
    assert.equal(getTotal([]), 0);
  });

  it("sums completed intervals", () => {
    assert.equal(
      getTotal([
        { start: 100, end: 200 },
        { start: 300, end: 500 },
      ]),
      300,
    );
  });

  it("ignores intervals without end", () => {
    assert.equal(getTotal([{ start: 100, end: 200 }, { start: 300 }]), 100);
  });

  it("ignores intervals without start", () => {
    assert.equal(getTotal([{ end: 200 }]), 0);
  });
});

describe("getCurrentTotal", () => {
  it("returns completed total when no open interval", () => {
    assert.equal(getCurrentTotal([{ start: 100, end: 200 }]), 100);
  });

  it("adds elapsed time on open tail interval", () => {
    let start = Date.now() - 5_000;
    let total = getCurrentTotal([
      { start: 100, end: 400 }, // 300
      { start }, // ~5_000
    ]);
    // sanity: completed portion is included and open portion is at least 5s
    assert.ok(total >= 5_000 + 300);
    assert.ok(total < 5_000 + 300 + 1_000);
  });

  it("ignores open tail that has no start", () => {
    assert.equal(getCurrentTotal([{ start: 100, end: 400 }, {}]), 300);
  });

  it("keeps a player's time within a still-open half's elapsed time, even after several subs", () => {
    // Regression for the stats page reporting >100% played: while a half is
    // still in progress, a player's own gameTime closes on every position
    // swap, but the game-level gameTime for that half stays open until the
    // half itself ends. Both sides must use getCurrentTotal (elapsed-to-now)
    // rather than a closed-intervals-only sum, or the player's total can
    // exceed the game's total.
    let halfStart = Date.now() - 20_000;
    let gameTime = [{ start: halfStart }];

    let playerTime = [
      { position: "Fullback R", start: halfStart, end: halfStart + 5_000 },
      { position: "Midfielder C", start: halfStart + 5_000, end: halfStart + 12_000 },
      { position: "Forward R", start: halfStart + 12_000 },
    ];

    let gameTotal = getCurrentTotal(gameTime);
    let playerTotal = getCurrentTotal(playerTime);

    assert.ok(playerTotal <= gameTotal);
  });
});

describe("player status predicates", () => {
  it("isInPlayPlayer matches inPlay status", () => {
    assert.equal(isInPlayPlayer(makePlayerGame({ status: { _: "inPlay", position: 0 } })), true);
    assert.equal(isInPlayPlayer(makePlayerGame({ status: { _: "out" } })), false);
    assert.equal(isInPlayPlayer(makePlayerGame()), false);
  });

  it("isOnDeckPlayer matches onDeck status", () => {
    assert.equal(
      isOnDeckPlayer(makePlayerGame({ status: { _: "onDeck", targetPosition: 1 } })),
      true,
    );
    assert.equal(isOnDeckPlayer(makePlayerGame({ status: { _: "inPlay", position: 0 } })), false);
  });

  it("isOutPlayer matches only out status (not missing status)", () => {
    assert.equal(isOutPlayer(makePlayerGame({ status: { _: "out" } })), true);
    assert.equal(isOutPlayer(makePlayerGame()), false);
  });

  it("filterOutPlayers also treats missing status as out", () => {
    assert.equal(filterOutPlayers(makePlayerGame()), true);
    assert.equal(filterOutPlayers(makePlayerGame({ status: { _: "out" } })), true);
    assert.equal(filterOutPlayers(makePlayerGame({ status: { _: "inPlay", position: 0 } })), false);
  });

  it("filterNotPlayingPlayers matches notPlaying only", () => {
    assert.equal(filterNotPlayingPlayers(makePlayerGame({ status: { _: "notPlaying" } })), true);
    assert.equal(filterNotPlayingPlayers(makePlayerGame()), false);
  });
});

describe("GameTimeCalculator", () => {
  it("throws when constructed with null game", () => {
    assert.throws(() => new GameTimeCalculator(null as any), /Game state cannot be null/);
  });

  it("initializes gameTime when missing", () => {
    let game = { ...makeGame(), gameTime: undefined as any } as GameState;
    let calc = new GameTimeCalculator(game);
    assert.deepEqual(calc.times, []);
    assert.equal(game.gameTime, calc.times);
  });

  it("start pushes a new interval when empty", () => {
    let game = makeGame();
    let calc = new GameTimeCalculator(game);
    calc.start();
    assert.equal(calc.times.length, 1);
    assert.equal(typeof calc.times[0].start, "number");
    assert.equal(calc.times[0].end, undefined);
  });

  it("start is a no-op when current interval is still open", () => {
    let game = makeGame();
    let calc = new GameTimeCalculator(game);
    calc.start();
    let firstStart = calc.times[0].start;
    calc.start();
    assert.equal(calc.times.length, 1);
    assert.equal(calc.times[0].start, firstStart);
  });

  it("start pushes a new interval after previous ended", () => {
    let game = makeGame({ gameTime: [{ start: 100, end: 200 }] });
    let calc = new GameTimeCalculator(game);
    calc.start();
    assert.equal(calc.times.length, 2);
  });

  it("end throws when times is empty", () => {
    let calc = new GameTimeCalculator(makeGame());
    assert.throws(() => calc.end(), /Cannot end time without starting/);
  });

  it("end sets the end time on the open interval", () => {
    let game = makeGame({ gameTime: [{ start: 100 }] });
    let calc = new GameTimeCalculator(game);
    calc.end(500);
    assert.equal(calc.times[0].end, 500);
  });

  it("end does not overwrite an already-ended interval", () => {
    let game = makeGame({ gameTime: [{ start: 100, end: 200 }] });
    let calc = new GameTimeCalculator(game);
    calc.end(999);
    assert.equal(calc.times[0].end, 200);
  });

  it("isGameOn reflects whether current interval is open", () => {
    let calc = new GameTimeCalculator(makeGame());
    assert.ok(!calc.isGameOn());
    calc.start();
    assert.ok(calc.isGameOn());
    calc.end(Date.now() + 1);
    assert.ok(!calc.isGameOn());
  });

  it("getLastStartTime / getLastEndTime return the tail fields", () => {
    let game = makeGame({
      gameTime: [
        { start: 100, end: 200 },
        { start: 300, end: 400 },
      ],
    });
    let calc = new GameTimeCalculator(game);
    assert.equal(calc.getLastStartTime(), 300);
    assert.equal(calc.getLastEndTime(), 400);
  });
});

describe("PlayerGameTimeCalculatorBase", () => {
  let game: GameState;
  let gameCalc: GameTimeCalculator;
  let player: PlayerGame;
  let calc: PlayerGameTimeCalculatorBase;

  beforeEach(() => {
    game = makeGame();
    gameCalc = new GameTimeCalculator(game);
    gameCalc.start(); // game is on
    player = makePlayerGame();
    calc = new PlayerGameTimeCalculatorBase(player, gameCalc);
  });

  it("initializes gameTime on the player when missing", () => {
    let p = { ...makePlayerGame(), gameTime: undefined as any } as PlayerGame;
    let c = new PlayerGameTimeCalculatorBase(p, gameCalc);
    assert.deepEqual(c.times, []);
    assert.equal(p.gameTime, c.times);
  });

  it("start is a no-op when game is not on", () => {
    let offGame = makeGame();
    let offGameCalc = new GameTimeCalculator(offGame);
    let c = new PlayerGameTimeCalculatorBase(player, offGameCalc);
    c.position("striker");
    c.start();
    assert.equal(c.times[0].start, undefined);
  });

  it("start is a no-op when no current position", () => {
    calc.start();
    assert.equal(calc.times.length, 0);
  });

  it("start sets the start time when a position exists and interval is open", () => {
    calc.position("striker");
    // position() on empty list just stages the position; start() is what opens the interval.
    assert.equal(calc.times[0].start, undefined);
    calc.start();
    assert.equal(typeof calc.times[0].start, "number");
  });

  it("start is a no-op when interval already ended", () => {
    calc.times.push({ position: "striker", start: 100, end: 200 });
    calc.start();
    assert.equal(calc.times[0].end, 200);
  });

  it("end sets end on open interval", () => {
    calc.position("striker");
    calc.start();
    calc.end(999);
    assert.equal(calc.times[0].end, 999);
  });

  it("end is a no-op when no start on current interval", () => {
    calc.times.push({ position: "striker" });
    calc.end(999);
    assert.equal(calc.times[0].end, undefined);
  });

  it("end is a no-op when already ended", () => {
    calc.times.push({ position: "striker", start: 100, end: 200 });
    calc.end(999);
    assert.equal(calc.times[0].end, 200);
  });

  it("position on fresh calc pushes a position entry", () => {
    calc.position("striker");
    assert.equal(calc.times[0].position, "striker");
  });

  it("position on a not-yet-started entry updates position in place", () => {
    // Game is off so start() won't set start
    let offGame = makeGame();
    let offGameCalc = new GameTimeCalculator(offGame);
    let c = new PlayerGameTimeCalculatorBase(player, offGameCalc);
    c.position("striker");
    c.position("keeper");
    assert.equal(c.times.length, 1);
    assert.equal(c.times[0].position, "keeper");
  });

  it("position while playing ends current interval and opens a new one", () => {
    calc.position("striker");
    calc.start();
    assert.ok(calc.hasStarted());
    calc.position("keeper");
    assert.equal(calc.times.length, 2);
    assert.equal(typeof calc.times[0].end, "number");
    assert.equal(calc.times[1].position, "keeper");
    assert.equal(typeof calc.times[1].start, "number");
    assert.equal(calc.times[1].end, undefined);
  });

  it("playerOut pops the unstarted entry when not started", () => {
    let offGame = makeGame();
    let offGameCalc = new GameTimeCalculator(offGame);
    let c = new PlayerGameTimeCalculatorBase(player, offGameCalc);
    c.position("striker"); // pushed without start because game off
    c.playerOut();
    assert.equal(c.times.length, 0);
  });

  it("playerOut ends the current interval when started", () => {
    calc.position("striker");
    calc.start();
    calc.playerOut();
    assert.ok(calc.times[0].end);
    assert.equal(calc.times.length, 1);
  });

  it("hasStarted reflects whether the tail interval has a start", () => {
    assert.equal(calc.hasStarted(), false);
    calc.position("striker");
    assert.equal(calc.hasStarted(), false);
    calc.start();
    assert.equal(calc.hasStarted(), true);
  });

  it("currentPosition returns the tail entry's position", () => {
    assert.equal(calc.currentPosition(), undefined);
    calc.position("striker");
    assert.equal(calc.currentPosition(), "striker");
  });

  it("getLastStartTime returns the tail start", () => {
    calc.position("striker");
    calc.start();
    assert.equal(calc.getLastStartTime(), calc.times[0].start);
    assert.equal(typeof calc.getLastStartTime(), "number");
  });

  it("total sums completed intervals", () => {
    calc.times.push({ position: "a", start: 100, end: 300 });
    calc.times.push({ position: "b", start: 500, end: 800 });
    assert.equal(calc.total(), 500);
  });

  it("isGameOn delegates to gameCalc", () => {
    assert.equal(calc.isGameOn(), gameCalc.isGameOn());
    gameCalc.end(Date.now() + 1);
    assert.equal(calc.isGameOn(), gameCalc.isGameOn());
  });
});

describe("gameTimeBetween", () => {
  it("sums the game clock's running time between two moments", () => {
    let times = [{ start: 1_000, end: 1_100 }, { start: 1_200, end: 1_300 }, { start: 1_400 }];
    assert.equal(gameTimeBetween(times, 1_050, 1_250), 100);
    assert.equal(gameTimeBetween(times, 1_100, 1_200), 0);
    assert.equal(gameTimeBetween(times, 1_450, 1_500), 50);
  });
});

// Timestamps from T, as a clock never reads 0.
const T = 1_000_000;

describe("PlayerGameTimeCalculatorBase.stintTotal", () => {
  it("keeps the stint going across moves to another position", () => {
    let game = makeGame({ gameTime: [{ start: T + 0 }] });
    let player = makePlayerGame({
      gameTime: [
        { start: T + 0, end: T + 100, position: "A" },
        { start: T + 101, end: T + 300, position: "B" },
        { start: T + 300, position: "A" },
      ],
    });
    let calc = new PlayerGameTimeCalculatorBase(player, new GameTimeCalculator(game));
    assert.equal(calc.stintTotal(), 299);
  });

  it("keeps the stint going across a pause", () => {
    let game = makeGame({
      gameTime: [
        { start: T + 0, end: T + 100 },
        { start: T + 5_000, end: T + 5_200 },
      ],
    });
    let player = makePlayerGame({
      gameTime: [
        { start: T + 0, end: T + 100, position: "A" },
        { start: T + 5_000, end: T + 5_200, position: "A" },
        { position: "A" },
      ],
    });
    let calc = new PlayerGameTimeCalculatorBase(player, new GameTimeCalculator(game));
    assert.equal(calc.stintTotal(), 300);
  });

  it("starts a new stint when the player comes back in from the bench", () => {
    let game = makeGame({ gameTime: [{ start: T + 0 }] });
    let player = makePlayerGame({
      gameTime: [
        { start: T + 0, end: T + 100_000, position: "A" },
        { start: T + 160_000, end: T + 170_000, position: "B" },
        { start: T + 170_000, position: "A" },
      ],
    });
    let calc = new PlayerGameTimeCalculatorBase(player, new GameTimeCalculator(game));
    assert.equal(calc.stintTotal(), 10_000);
  });

  it("is 0 for a player who just came in", () => {
    let game = makeGame({ gameTime: [{ start: T + 0 }] });
    let player = makePlayerGame({
      gameTime: [
        { start: T + 0, end: T + 100_000, position: "A" },
        { start: T + 160_000, position: "B" },
      ],
    });
    let calc = new PlayerGameTimeCalculatorBase(player, new GameTimeCalculator(game));
    assert.equal(calc.stintTotal(), 0);
  });
});
