// Prints what a file becomes once its html`...` templates are compacted:
// `node compiler/print.js src/web/pages/teams.page.ts`.
import { readFileSync } from "node:fs";
import { compactHtml } from "./compact-html.js";

for (let file of process.argv.slice(2)) {
  let code = readFileSync(file, "utf8");
  console.log(`// ${file}\n${compactHtml(code, file) ?? code}`);
}
