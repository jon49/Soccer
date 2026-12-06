// @ts-check
import { run } from "../../app/runtime.js";

// Match page: tap a player to select them, then tap where they go. A field
// position queues a bench player for it (or moves a field player there); a
// queued player's own spot swaps just them in; the Bench and Not playing boxes
// move the selected player off. With a queued player selected, the Swap button
// reads "Swap" and swaps just them in. Tapping our score selects it too, and the next
// player tapped gets the goal. Tapping anywhere else clears the selection.
// Holding a score takes a point back (with the Goal stat on, from the next
// player tapped).
//
// `matchSelect(root, view)` when the play view (play.page.tsx) is on the
// page: listens until the function it returns is called.

/**
 * The play view: its root element, and the handlers the taps run, by name.
 * @typedef {{ root: Element, actions: Record<string, (params: Record<string, string>) => unknown>, setQueuedSelected(selected: boolean): void }} PlayView
 */

/** @type {HTMLElement | null} */
let selected = null;
/** @type {PlayView | null} */
let view = null;

function clear() {
  selected?.classList.remove("is-selected");
  selected = null;
  delete document.body.dataset.selecting;
  swapLabel();
}

// The selected player, when they're queued for a field position.
function selectedQueued() {
  return selected?.dataset.status === "onDeck" && selected.closest("[data-position]")
    ? selected
    : null;
}

// "Swap 3" swaps every queued player on; with one of them selected it reads
// "Swap" and swaps just them.
function swapLabel() {
  view?.setQueuedSelected(!!selectedQueued());
}

/**
 * @param {HTMLElement} el
 */
function select(el) {
  clear();
  selected = el;
  el.classList.add("is-selected");
  document.body.dataset.selecting = el.dataset.status;
  swapLabel();
}

/**
 * @param {string} handler
 * @param {Record<string, string>} params
 */
function post(handler, params) {
  clear();
  let action = view?.actions[handler];
  if (view && action) run(view.root.app, handler, action, params);
}

/**
 * @param {HTMLElement} el
 */
function moveOffHandler(el) {
  let status = selected?.dataset.status;
  if (el.dataset.target === "notPlaying") return "playerNotPlaying";
  return status === "inPlay" ? "playerNowOut" : status === "onDeck" ? "cancelOnDeck" : null;
}

/**
 * The scorer's points: the basketball-mode choice, if shown.
 * @returns {Record<string, string>}
 */
function scorePoints() {
  let checked = document.querySelector("input[name=scorePoints]:checked");
  return checked instanceof HTMLInputElement ? { points: checked.value } : {};
}

/**
 * After the score is selected: a goal for the player tapped, or for no one.
 * Held instead of tapped, the same taps take a goal back.
 * @param {Element} t
 */
function onScoreSelected(t) {
  let player = t.closest("[data-player-id]");
  let target = t.closest("[data-target]");
  let handler = document.body.dataset.selecting === "unscore" ? "removePoint" : "scorePoint";
  if (t.closest(".score-points")) return;
  if (target instanceof HTMLElement && target.dataset.target === "noScorer") {
    post(handler, scorePoints());
  } else if (player instanceof HTMLElement) {
    post(handler, { playerId: player.dataset.playerId ?? "", ...scorePoints() });
  } else {
    clear();
  }
}

// --- Hold a score to take a point back -------------------------------------

const HOLD_MS = 500;
// Moving further than this while pressing is a scroll, not a hold.
const HOLD_SLOP_PX = 10;

/** @type {{ el: HTMLElement, x: number, y: number, timer: number } | null} */
let hold = null;
// The current press took a point back, so the click it ends with mustn't
// also add one.
let held = false;

/**
 * @param {EventTarget | null} t
 */
function scoreAt(t) {
  let score = t instanceof Element ? t.closest(".match-bar .score") : null;
  return score instanceof HTMLElement ? score : null;
}

function cancelHold() {
  if (!hold) return;
  clearTimeout(hold.timer);
  hold.el.classList.remove("is-pressing");
  hold = null;
}

/**
 * @param {HTMLElement} score
 */
function takeBack(score) {
  cancelHold();
  held = true;
  navigator.vibrate?.(20);
  if (score.id === "opponentPoints") {
    post("oPointsDecPlay", {});
  } else if (score.dataset.status === "score") {
    // The Goal stat is on: the next tap picks whose goal it was.
    select(score);
    document.body.dataset.selecting = "unscore";
  } else {
    post("removePoint", {});
  }
}

/** @param {PointerEvent} e */
function onPointerDown(e) {
  held = false;
  cancelHold();
  let score = scoreAt(e.target);
  if (!score || !e.isPrimary || e.button !== 0) return;
  score.classList.add("is-pressing");
  hold = {
    el: score,
    x: e.clientX,
    y: e.clientY,
    timer: window.setTimeout(() => takeBack(score), HOLD_MS),
  };
}

/** @param {PointerEvent} e */
function onPointerMove(e) {
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP_PX) cancelHold();
}

/** @param {KeyboardEvent} e */
function onKeyDown(e) {
  // A keyboard click has no pointerdown to reset `held`.
  held = false;
  if (e.key === "Escape") clear();
}

// Swallow the click that ends a hold, before it submits or selects anything.
// With a queued player selected, the Swap button swaps just them, in place of
// its own swapAll. On window, so it runs before the handlers' listener on
// document (app/runtime.ts).
/** @param {MouseEvent} e */
function onClickCapture(e) {
  let queued = selectedQueued();
  let swap = e.target instanceof Element && e.target.closest(".swap-all");
  if (held) {
    held = false;
  } else if (queued && swap) {
    post("swap", { playerId: queued.dataset.playerId ?? "" });
  } else {
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
}

// No menu on a held score. A right-click or the menu key takes a point back
// too, for mouse and keyboard users.
/** @param {MouseEvent} e */
function onContextMenu(e) {
  let score = scoreAt(e.target);
  if (!score) return;
  e.preventDefault();
  if (!held) takeBack(score);
}

// The Bench button hides the bench so the field gets the whole screen. The
// choice is remembered on this device.
const BENCH_HIDDEN_KEY = "match-bench-hidden";

/**
 * @param {boolean} hidden
 */
function showBench(hidden) {
  if (hidden) {
    document.body.dataset.bench = "hidden";
  } else {
    delete document.body.dataset.bench;
  }
  document.querySelector("[data-bench-toggle]")?.setAttribute("aria-expanded", String(!hidden));
}

function toggleBench() {
  let hidden = document.body.dataset.bench !== "hidden";
  showBench(hidden);
  try {
    localStorage.setItem(BENCH_HIDDEN_KEY, hidden ? "1" : "0");
  } catch {}
}

// The play view is drawn again after each action, and after a sync brings
// new data: keep the bench button's state, and a selection made before it.
function afterAction() {
  showBench(document.body.dataset.bench === "hidden");
  if (!selected) return;
  if (!selected.isConnected) {
    // Drawn again: pick up the same player (or score) again.
    let { playerId, status } = selected.dataset;
    let same = document.querySelector(
      playerId
        ? `[data-player-id="${playerId}"][data-status="${status}"]`
        : `[data-status="${status}"]`,
    );
    if (!(same instanceof HTMLElement)) {
      clear();
      return;
    }
    selected = same;
  }
  selected.classList.add("is-selected");
  swapLabel();
}

/** @param {MouseEvent} e */
function onClick(e) {
  let t = e.target;
  if (!(t instanceof Element)) return;
  if (t.closest("[data-bench-toggle]")) {
    toggleBench();
    return;
  }
  let player = t.closest("[data-player-id]");
  let position = t.closest("[data-position]");
  let target = t.closest("[data-target]");
  let score = t.closest("[data-status=score]");

  if (!selected) {
    let pick = score ?? player;
    if (pick instanceof HTMLElement) select(pick);
    return;
  }

  if (selected.dataset.status === "score") {
    score === selected ? clear() : onScoreSelected(t);
    return;
  }

  let playerId = selected.dataset.playerId ?? "";
  if (target instanceof HTMLElement) {
    let handler = moveOffHandler(target);
    handler ? post(handler, { playerId }) : clear();
  } else if (player === selected) {
    clear();
  } else if (position?.contains(selected) && selected.dataset.status === "onDeck") {
    // A queued player, then their own spot: swap just them in now.
    post("swap", { playerId });
  } else if (position instanceof HTMLElement && !position.contains(selected)) {
    post("updateUserPosition", { playerId, position: position.dataset.position ?? "" });
  } else if (score instanceof HTMLElement) {
    select(score);
  } else if (player instanceof HTMLElement) {
    select(player);
  } else {
    clear();
  }
}

/** @type {[string, (e: any) => void][]} */
const listeners = [
  ["pointerdown", onPointerDown],
  ["pointermove", onPointerMove],
  ["pointerup", cancelHold],
  ["pointercancel", cancelHold],
  ["keydown", onKeyDown],
  ["contextmenu", onContextMenu],
  ["click", onClick],
  ["app:done", afterAction],
  ["app:refresh", afterAction],
];

/** @param {PlayView} playView */
export function matchSelect(playView) {
  view = playView;
  try {
    showBench(localStorage.getItem(BENCH_HIDDEN_KEY) === "1");
  } catch {}
  window.addEventListener("click", onClickCapture, true);
  for (let [type, f] of listeners) document.addEventListener(type, f);
  return () => {
    window.removeEventListener("click", onClickCapture, true);
    for (let [type, f] of listeners) document.removeEventListener(type, f);
    cancelHold();
    if (view === playView) view = null;
    selected = null;
  };
}
