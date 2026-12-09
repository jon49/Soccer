// `npm run show FILE ...`: prints what each file becomes once its html`...`
// templates are compiled (compiler/print.js). FILE is a path, or a name or the
// end of a path under src/ (`match.page.ts`, `match/shared.ts`).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

let files = readdirSync("src", { recursive: true }).map((x) => `src/${x}`);
let paths = process.argv.slice(2).map((name) => {
  if (existsSync(name)) return name;
  let found = files.filter((x) => x.endsWith(`/${name}`));
  if (found.length === 1) return found[0];
  console.error(
    found.length ? `${name} is ambiguous:\n  ${found.join("\n  ")}` : `No file ${name} under src/`,
  );
  process.exit(1);
});
if (!paths.length) {
  console.error("Usage: npm run show FILE ...");
  process.exit(1);
}
execFileSync("node", ["compiler/print.js", ...paths], { stdio: "inherit" });
