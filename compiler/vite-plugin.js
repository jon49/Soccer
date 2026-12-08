import { dirname, relative, resolve } from "node:path"
import { compile } from "./compile.js"

// Compiles the components in each .tsx file, before Vite strips the types.
// The context keeps its fields' names (`debug`) in the development mode,
// as `vite` and `vite build --mode development` run.
export function tsxContext({ runtime = "compiler/runtime.ts", debug } = {}) {
    let runtimePath
    return {
        name: "tsx-context",
        enforce: "pre",
        configResolved(config) {
            runtimePath = resolve(config.root, runtime)
            debug ??= config.mode === "development"
        },
        transform(source, id) {
            let file = id.split("?")[0]
            if (!file.endsWith(".tsx")) return
            let path = relative(dirname(file), runtimePath)
            if (!path.startsWith(".")) path = "./" + path
            return { code: compile(source, { file, runtime: path, debug }), map: null }
        },
    }
}
