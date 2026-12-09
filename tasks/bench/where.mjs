// node where.mjs A.cpuprofile... [-- B.cpuprofile...]: what the match
// workload's CPU went on, by kind of work, in ms per run (CPU profiles from
// bench.mjs's PROFILE= on an unminified build, vite build --minify false).
// Each sample goes in the first bucket that fits its stack:
//   test driver   Playwright's injected script (finding and checking elements)
//   IndexedDB     idb-keyval and the browser's IndexedDB calls
//   timers        gameTimer, its rAF updates and the stint shading
//   to the DOM    dom.js putting HTML in the page (innerHTML, fill, replace)
//   HTML strings  the views building their HTML
//   data          the rest of the app's code reading and shaping records
//   action/other  the actions themselves, the router, events
// (program) and (idle) are the browser outside JavaScript, and left out.
// LEAF="bucket" also lists the functions (and their callers) in that bucket.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

let args = process.argv.slice(2);
let cut = args.indexOf("--");
let sets = cut < 0 ? [args] : [args.slice(0, cut), args.slice(cut + 1)];

let fileOf = (url) => (url ? basename(url).replace(/-[\w-]{8}(\.js)$/, "$1") : "");
const IDB_NATIVE = new Set([
  "get",
  "put",
  "getAll",
  "transaction",
  "objectStore",
  "openCursor",
  "delete",
  "open",
  "getAllKeys",
]);
// idb-keyval is bundled at the top of utils.js, before data/db.ts.
const IDB_FN =
  /^(promisifyRequest|createStore|defaultGetStore|getDB|get\$1|set\$1|getMany|setMany|update\$1|del|keys|values|entries|request\.\w|store\.\w|\(anonymous\)?$)/;
const TIMERS = new Set([
  "gameTimer",
  "GameTimer",
  "update",
  "applyShade",
  "shadeColors",
  "formatTime",
  "computeTotal",
  "aheadOfFairShare",
  "raf",
]);
const DOM = new Set([
  "fill",
  "replace",
  "fragment",
  "append",
  "prepend",
  "before",
  "after",
  "remove",
  "runLoads",
  "sweep",
]);
const VIEW =
  /View$|^(playerCard|subButton|subMark|html|escape|\$esc|\$value|positionPlayersView.*|when)$/;
const DATA_FILES = new Set([
  "validators.js",
  "shared.js",
  "state-logic.js",
  "utils.js",
  "lib.js",
  "db.js",
]);

function bucket(stack) {
  let leaf = stack[stack.length - 1].callFrame;
  if (leaf.functionName === "(garbage collector)") return "GC";
  if (stack.some(({ callFrame: c }) => !c.url && c.lineNumber >= 0)) return "test driver";
  let isIdb = ({ functionName: f, url, lineNumber }) =>
    (!url && IDB_NATIVE.has(f)) ||
    (fileOf(url) === "utils.js" && IDB_FN.test(f) && lineNumber < 100);
  if (isIdb(leaf) || stack.some((n) => isIdb(n.callFrame) && n.callFrame.url)) return "IndexedDB";
  let names = stack.map((n) => n.callFrame.functionName);
  if (
    stack.some(
      ({ callFrame: c }) => fileOf(c.url) === "match.page.js" && TIMERS.has(c.functionName),
    )
  )
    return "timers";
  if (stack.some(({ callFrame: c }) => fileOf(c.url) === "index.js" && DOM.has(c.functionName)))
    return "to the DOM";
  if (names.some((f) => VIEW.test(f))) return "HTML strings";
  if (DATA_FILES.has(fileOf(leaf.url))) return "data";
  return "action/other";
}

let leaves = new Map();
function sum(files) {
  let out = new Map();
  for (let file of files) {
    let { nodes, samples, timeDeltas } = JSON.parse(readFileSync(file, "utf8"));
    let byId = new Map(nodes.map((n) => [n.id, n]));
    let parent = new Map();
    for (let n of nodes) for (let c of n.children ?? []) parent.set(c, n.id);
    let memo = new Map();
    for (let i = 1; i < samples.length; i++) {
      let id = samples[i - 1];
      let f = byId.get(id).callFrame.functionName;
      if (f === "(idle)" || f === "(program)" || f === "(root)") continue;
      if (!memo.has(id)) {
        let stack = [];
        for (let x = id; x != null; x = parent.get(x)) stack.unshift(byId.get(x));
        memo.set(id, bucket(stack.slice(1)));
      }
      let k = memo.get(id);
      if (process.env.LEAF === k) {
        let c = byId.get(id).callFrame;
        let p = byId.get(parent.get(id))?.callFrame;
        let lk = `${c.functionName} ${fileOf(c.url)} <- ${p?.functionName} ${fileOf(p?.url)}`;
        leaves.set(lk, (leaves.get(lk) ?? 0) + timeDeltas[i] / 1e3 / files.length);
      }
      out.set(k, (out.get(k) ?? 0) + timeDeltas[i] / 1e3 / files.length);
    }
  }
  return out;
}

let results = sets.map(sum);
let order = [
  "test driver",
  "IndexedDB",
  "data",
  "HTML strings",
  "to the DOM",
  "timers",
  "action/other",
  "GC",
];
let pct = (m, k) => {
  let app = [...m].filter(([b]) => b !== "test driver").reduce((a, [, v]) => a + v, 0);
  return k === "test driver" ? "" : `${((100 * (m.get(k) ?? 0)) / app).toFixed(0).padStart(4)}%`;
};
for (let k of order)
  console.log(
    k.padEnd(14),
    results.map((m) => `${(m.get(k) ?? 0).toFixed(1).padStart(8)}${pct(m, k)}`).join("   "),
  );
let app = (m) => [...m].filter(([b]) => b !== "test driver").reduce((a, [, v]) => a + v, 0);
console.log(
  "app total".padEnd(14),
  results.map((m) => `${app(m).toFixed(1).padStart(8)}`).join("        "),
);
if (process.env.LEAF)
  for (let [k, v] of [...leaves].sort((a, b) => b[1] - a[1]).slice(0, 25))
    console.log(v.toFixed(1).padStart(8), k);
