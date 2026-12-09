// node prof.mjs A.cpuprofile... [-- B.cpuprofile...]: what the CPU profiles
// (bench.mjs's PROFILE=) spent their time on, per run: self and inclusive
// time by function (name and file, the build's hash left out), and self time
// by file. With a second set after --, each row is A, B and B - A, sorted by
// the difference. Profiles of unminified builds (vite build --minify false)
// name the functions.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

let args = process.argv.slice(2);
let cut = args.indexOf("--");
let sets = cut < 0 ? [args] : [args.slice(0, cut), args.slice(cut + 1)];
let top = +(process.env.TOP ?? 40);

let fileOf = (url) => (url ? basename(url).replace(/-[\w-]{8}(\.js)$/, "$1") : "");
let keyOf = ({ functionName, url }) => `${functionName || "(anonymous)"} ${fileOf(url)}`.trim();

// Milliseconds per run, by key: self, inclusive, and self by file.
function sum(files) {
  let self = new Map(),
    total = new Map(),
    byFile = new Map();
  let add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v / files.length);
  for (let file of files) {
    let { nodes, samples, timeDeltas } = JSON.parse(readFileSync(file, "utf8"));
    let byId = new Map(nodes.map((n) => [n.id, n]));
    let parent = new Map();
    for (let n of nodes) for (let c of n.children ?? []) parent.set(c, n.id);
    for (let i = 1; i < samples.length; i++) {
      let ms = timeDeltas[i] / 1e3;
      let node = byId.get(samples[i - 1]);
      if (node.callFrame.functionName === "(idle)") continue;
      add(self, keyOf(node.callFrame), ms);
      add(byFile, fileOf(node.callFrame.url) || node.callFrame.functionName || "(native)", ms);
      let seen = new Set();
      for (let id = node.id; id != null; id = parent.get(id)) {
        let k = keyOf(byId.get(id).callFrame);
        if (!seen.has(k)) {
          seen.add(k);
          add(total, k, ms);
        }
      }
    }
  }
  return { self, total, byFile };
}

let f = (x) => (x ?? 0).toFixed(1).padStart(8);
let [a, b] = sets.map(sum);
for (let [title, kind] of [
  ["self ms per run", "self"],
  ["inclusive ms per run", "total"],
  ["self ms per run, by file", "byFile"],
]) {
  console.log(`\n== ${title}${b ? "  (A, B, B - A)" : ""}`);
  let keys = new Set([...a[kind].keys(), ...(b ? b[kind].keys() : [])]);
  let rows = [...keys].map((k) => [k, a[kind].get(k) ?? 0, b?.[kind].get(k) ?? 0]);
  rows.sort(b ? (x, y) => Math.abs(y[2] - y[1]) - Math.abs(x[2] - x[1]) : (x, y) => y[1] - x[1]);
  for (let [k, x, y] of rows.slice(0, top))
    console.log(b ? `${f(x)}${f(y)}${f(y - x)}  ${k}` : `${f(x)}  ${k}`);
}
