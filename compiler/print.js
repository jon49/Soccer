// Prints what a file becomes once its html`...` templates are compiled:
// `npm run show src/views.ts`.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { project } from "./compile.js"

let compiler = project(resolve("tsconfig.json"))
for (let file of process.argv.slice(2)) {
    let path = resolve(file), code = readFileSync(path, "utf8")
    console.log(`// ${file}\n${compiler.compile(code, path) ?? code}`)
}
