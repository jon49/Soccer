// Prints what a file's components compile to: `npm run show src/Timer.tsx`,
// with the context's fields named for their variables after `--debug`
// (or `--development`): `npm run show -- --debug src/Timer.tsx`.
import { readFileSync } from "node:fs"
import { compile } from "./compile.js"

let args = process.argv.slice(2)
let debug = args.some(a => a === "--debug" || a === "--development")
for (let file of args.filter(a => !a.startsWith("--"))) {
    console.log(`// ${file}\n${compile(readFileSync(file, "utf8"), { file, debug })}`)
}
