// Prints what a file's components compile to: `npm run show src/Timer.tsx`.
import { readFileSync } from "node:fs"
import { compile } from "./compile.js"

for (let file of process.argv.slice(2)) {
    console.log(`// ${file}\n${compile(readFileSync(file, "utf8"), { file })}`)
}
