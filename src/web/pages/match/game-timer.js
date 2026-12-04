// @ts-check

class Timer {
  times = new Map();

  constructor() {}

  /**
   * @param {GameTimer} instance
   * */
  add(instance) {
    let time = instance.interval;
    if (this.times.get(time)?.add(instance)) return;

    let m = new Set([instance]);
    this.times.set(time, m);
    let interval = setInterval(() => {
      if (m.size === 0) {
        this.times.delete(time);
        clearInterval(interval);
        return;
      }
      requestAnimationFrame(() => {
        let currentTime = +new Date();
        for (let instance of m) {
          // Gone from the page: drawn again, or the page left.
          if (instance.el.isConnected) instance.update(currentTime);
          else m.delete(instance);
        }
      });
    }, time);
  }

  /**
   * @param {GameTimer} instance
   * */
  remove(instance) {
    let time = instance.interval;
    let m = this.times.get(time);
    if (!m) return;
    m.delete(instance);
    if (m.size === 0) this.times.delete(time);
  }
}

let timer = new Timer();

// Fallback for how long a player can be in a position before being flagged
// as not recently substituted in, when a per-element override isn't set via
// data-stale-after (see team settings).
const DEFAULT_STALE_AFTER_MS = 8 * 60 * 1e3;

/**
 * Total elapsed time represented by a start/total pair, as of `currentTime`.
 * When `start` is absent (the interval isn't currently running), this is
 * just `total` — the pair represents a value that has stopped growing.
 *
 * @param {number} currentTime
 * @param {string | undefined} start
 * @param {string | undefined} total
 */
function computeTotal(currentTime, start, total) {
  let start_ = +(start || 0) || currentTime;
  let total_ = +(total || 0);
  return total_ + (currentTime - start_);
}

/**
 * @param {number} grandTotal
 */
function formatTime(grandTotal) {
  let time = new Date(grandTotal);
  let seconds = `${time.getSeconds()}`.padStart(2, "0");
  let minutes = `${time.getMinutes()}`.padStart(2, "0");
  let hours = (grandTotal / 1e3 / 60 / 60) | 0;
  return `${hours ? `${hours}:` : ""}${minutes}:${seconds}`;
}

// --- Shading -------------------------------------------------------------
// Elements with the `game-shader` class (or a `game-shader` ancestor, for a
// timer nested inside a shaded button) get a background/text color that
// shifts toward the theme's contrast color as a player gets further past
// their fair share of the game: the game's elapsed time times
// `data-fair-share` (field spots over players available). They're fully
// shaded once ahead by `data-shade-scale` ms. Computing it here — on the same
// tick that updates the timer text — keeps it live instead of only
// refreshing when the page is drawn again.

// The background blends smoothly, but the text is only ever dark or light:
// whichever reads better on the blended color. Mid blends, where neither
// reaches 7:1 (WCAG AAA), are skipped: the shade jumps from the last one dark
// text reads on to the first one light text does, or the other way round.

// A little over 7:1, for rounding to whole sRGB values on screen.
const MIN_CONTRAST = 7.2;

const DARK_TEXT = [0, 0, 0];
const LIGHT_TEXT = [255, 255, 255];

/**
 * The shade color and the page surface it is blended over (nimble's
 * --nc-surface-1).
 * @returns {[number[], number[]]}
 */
function shadeColors() {
  let theme =
    document.documentElement.dataset.theme ||
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  return theme === "dark"
    ? [
        [255, 255, 255],
        [14, 15, 18],
      ]
    : [
        [19, 23, 31],
        [249, 250, 251],
      ];
}

/**
 * WCAG relative luminance.
 * @param {number[]} rgb
 */
function luminance(rgb) {
  let [r, g, b] = rgb.map((c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * @param {number[]} a
 * @param {number[]} b
 */
function contrast(a, b) {
  let [darker, lighter] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * How far `playerTotal` is past the player's fair share of `gameTotal`;
 * negative when behind.
 * @param {HTMLElement} el the timer, carrying data-fair-share
 * @param {number} playerTotal
 * @param {number} gameTotal
 */
function aheadOfFairShare(el, playerTotal, gameTotal) {
  let fairShare = +(el.dataset.fairShare || 1);
  return playerTotal - gameTotal * fairShare;
}

/**
 * @param {HTMLElement} el
 * @param {number} ahead ms past the player's fair share
 * @param {number} scale ms ahead at which the shade is full
 */
function applyShade(el, ahead, scale) {
  let alpha = Math.min(1, Math.max(0, +(ahead / scale).toFixed(3)));
  let [shade, surface] = shadeColors();
  let blend = (/** @type {number} */ a) => shade.map((c, i) => surface[i] * (1 - a) + c * a);
  let textOn = (/** @type {number[]} */ bg) =>
    contrast(bg, DARK_TEXT) >= contrast(bg, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;
  let readable = (/** @type {number} */ a) => {
    let bg = blend(a);
    return contrast(bg, textOn(bg)) >= MIN_CONTRAST;
  };
  if (!readable(alpha)) {
    let [low, high] = readableEdges(readable, alpha);
    alpha = alpha - low < high - alpha ? low : high;
  }
  el.style.setProperty("--game-shader-background", `rgba(${shade.join(",")},${alpha})`);
  el.style.setProperty("--game-shader-color", `rgb(${textOn(blend(alpha)).join(",")})`);
}

/**
 * The readable alphas nearest either side of the unreadable `alpha`. The
 * surface (0) and the shade (1) are readable, and contrast only falls toward
 * the middle, so the unreadable alphas make one band.
 * @param {(alpha: number) => boolean} readable
 * @param {number} alpha
 * @returns {[number, number]}
 */
function readableEdges(readable, alpha) {
  let edge = (/** @type {number} */ from, /** @type {number} */ to) => {
    // `from` is readable, `to` isn't; narrow in on the boundary.
    for (let i = 0; i < 20; i++) {
      let mid = (from + to) / 2;
      if (readable(mid)) from = mid;
      else to = mid;
    }
    return from;
  };
  return [Math.floor(edge(0, alpha) * 1e3) / 1e3, Math.ceil(edge(1, alpha) * 1e3) / 1e3];
}

class GameTimer {
  /**
   * @param {HTMLElement} el
   */
  constructor(el) {
    this.el = el;

    this.interval = +(el.dataset.interval ?? 0) || 1e3;

    this.update(Date.now());
  }

  /**
   * @param {number} currentTime
   */
  update(currentTime) {
    let el = this.el;
    let { start, total, static: static_ } = el.dataset;
    let grandTotal = computeTotal(currentTime, start, total);
    if (el.hasAttribute("data-flash")) {
      el.classList.add("flash");
    } else {
      el.classList.remove("flash");
    }
    if (static_ !== "") {
      timer.add(this);
    } else {
      timer.remove(this);
    }
    el.textContent = formatTime(grandTotal);
    if (el.hasAttribute("data-highlight-stale")) {
      let staleAfter = +(el.dataset.staleAfter || 0) || DEFAULT_STALE_AFTER_MS;
      let start_ = +(start || 0) || currentTime;
      let stint = currentTime - start_;
      // The player card's bar: fresh, then warm at half the stale limit, then
      // stale. No level while the clock is stopped.
      let level =
        static_ === ""
          ? ""
          : stint >= staleAfter
            ? "stale"
            : stint >= staleAfter / 2
              ? "warm"
              : "fresh";
      let card = el.closest(".player-card");
      if (card instanceof HTMLElement) card.dataset.stint = level;
    }

    let shadeEl = el.classList.contains("game-shader") ? el : el.closest(".game-shader");
    if (shadeEl instanceof HTMLElement) {
      let gameTotal = computeTotal(currentTime, el.dataset.gameStart, el.dataset.gameTotal);
      let scale = +(el.dataset.shadeScale || 0) || DEFAULT_STALE_AFTER_MS;
      applyShade(shadeEl, aheadOfFairShare(el, grandTotal, gameTotal), scale);
    }
  }
}

/** @type {WeakMap<HTMLElement, GameTimer>} */
let timers = new WeakMap();

// Each `[data-timer]` in `root` is a clock that runs from its data-start and
// data-total, until it leaves the page. Call it again after the page changes
// them, to show the change now rather than on the next tick.
/** @param {ParentNode} root */
export function syncTimers(root) {
  let now = Date.now();
  for (let el of root.querySelectorAll("[data-timer]")) {
    if (!(el instanceof HTMLElement)) continue;
    let instance = timers.get(el);
    if (instance) instance.update(now);
    else timers.set(el, new GameTimer(el));
  }
}
