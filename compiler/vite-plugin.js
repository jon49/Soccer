import { dirname, relative, resolve } from "node:path"
import { compile } from "./compile.js"

// Compiles the components in each .tsx file, before Vite strips the types.
export function tsxClosure({ runtime = "compiler/runtime.ts" } = {}) {
    let runtimePath
    return {
        name: "tsx-closure",
        enforce: "pre",
        configResolved(config) {
            runtimePath = resolve(config.root, runtime)
        },
        transform(source, id) {
            let file = id.split("?")[0]
            if (!file.endsWith(".tsx")) return
            let path = relative(dirname(file), runtimePath)
            if (!path.startsWith(".")) path = "./" + path
            return { code: compile(source, { file, runtime: path }), map: null }
        },
    }
}
