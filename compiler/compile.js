// Compiles every html`...` template away at build time, into a plain template
// literal that builds the same string, so no tag function runs in the browser.
// The tag it stands in for is html-template-tag 4.0.1's: `${x}` is escaped,
// `$${x}` goes in as it is, and an array is joined with "".
//
// What it does to a template:
//
// - It takes the whitespace out from between the tags (see `compactParts`).
// - A nested view put in as it is, `$${html`...`}`, becomes part of the outer
//   template rather than a string of its own.
// - A string literal put in, `${"x"}`, is escaped now and becomes text.
// - TypeScript's checker says what each other value is. A number, boolean or
//   null, or a string literal type with nothing to escape, goes in with no
//   escaping; an array gets `.join("")` (in a `$${}` too, where the tag would
//   have joined it and kept the `$`); a string or object gets `$esc(...)`;
//   and anything that may or may not be an array (`any`, `unknown`, a union
//   with an array in it) gets `$value(...)`, which checks, as the tag does.
// - A call to a small helper of the module's own, `const f = (a, b) => ...`,
//   is written out in place (`$${when(open, "hidden")}` is `${(open) ? "hidden" :
//   ""}`) where that can't change what runs: see `inline`.
//
// The tag is found by its name, `html`, and its templates are compiled only
// there: a template given to anything else is left as it is.
import ts from "typescript"
import { dirname, relative } from "node:path"

const isSpace = c => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f"

// Takes the whitespace out from between the tags of one template, the way JSX
// treats whitespace. `parts` are its raw literal parts, in order, with the
// `${}`s between them.
//
// - Between two tags, a tag and a `${}`, or a `${}` and the template's start or
//   end, a run of whitespace that holds a line break goes away.
// - Any other run with a line break, next to text, becomes one space.
// - A run with no line break stays as written (`</span> $${time}` keeps its
//   space).
// - Inside a tag, a run becomes one space, or nothing before the `>`. Inside a
//   quoted attribute value, nothing changes.
//
// It only reads the template's literal parts, so it doesn't know what a `${}`
// holds: put a space that has to show next to one on the same line. It doesn't
// know <pre>, <textarea>, <script>, <style> or comments either.
export function compactParts(parts) {
    let state = "text", quote = ""
    return parts.map(s => {
        let out = ""
        for (let i = 0; i < s.length;) {
            let c = s[i]
            if (state === "quote") {
                if (c === quote) state = "tag"
                out += c; i++
                continue
            }
            // A backslash before a line break continues the line; leave it be.
            if (isSpace(c) && s[i - 1] !== "\\") {
                let j = i
                while (j < s.length && isSpace(s[j])) j++
                let ws = s.slice(i, j)
                if (state === "tag") {
                    if (s[j] !== ">") out += " "
                } else if (!ws.includes("\n")) {
                    out += ws
                } else {
                    // The start of a part is the template's start or a `${}`'s
                    // end; the end of one (or its `$` of `$${}`) a `${}`'s start.
                    let afterBoundary = i === 0 || s[i - 1] === ">"
                    let beforeBoundary = j === s.length || s[j] === "<"
                        || (s[j] === "$" && j === s.length - 1)
                    if (!(afterBoundary && beforeBoundary)) out += " "
                }
                i = j
                continue
            }
            if (state === "text" && c === "<" && /[A-Za-z/!]/.test(s[i + 1] ?? "")) state = "tag"
            else if (state === "tag" && (c === '"' || c === "'")) { state = "quote"; quote = c }
            else if (state === "tag" && c === ">") state = "text"
            out += c; i++
        }
        return out
    })
}

// What the tag's escaping (html-es6cape's) does to a string.
const entities = { "&": "&amp;", ">": "&gt;", "<": "&lt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }
const escapeHtml = s => s.replace(/[&><"'`]/g, c => entities[c])

// A string as the text of a template literal.
const literalText = s => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")

const isHtml = (node, tag) => ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === tag

const skipParens = node => ts.isParenthesizedExpression(node) ? skipParens(node.expression) : node

// Whether `node`'s code can have `.x` put after it, or stand as an argument,
// without parentheses.
const isPrimary = node => ts.isIdentifier(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)
    || ts.isElementAccessExpression(node) || ts.isParenthesizedExpression(node) || ts.isLiteralExpression(node)
    || ts.isTemplateExpression(node) || ts.isTaggedTemplateExpression(node)
    || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword
    || node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.ThisKeyword
const wrap = (code, node) => isPrimary(node) ? code : `(${code})`

// Compiles the html`...` templates in one module, which `checker` has to know
// as `sf`. `runtime` is the import path of compiler/runtime.ts from the module.
// Returns null if the module has none.
export function compileSource(sf, checker, { runtime = "../compiler/runtime.ts", tag = "html" } = {}) {
    let code = sf.text
    if (!code.includes(`${tag}\``)) return null
    let helpers = new Set()

    // `node`'s source, with the templates in it compiled.
    function exprCode(node) {
        if (isHtml(node, tag)) return templateCode(node)
        let start = node.getStart(sf), edits = []
        let visit = n => {
            if (isHtml(n, tag)) edits.push([n.getStart(sf), n.end, templateCode(n)])
            else ts.forEachChild(n, visit)
        }
        ts.forEachChild(node, visit)
        let out = code.slice(start, node.end)
        for (let [a, b, text] of edits.sort((x, y) => y[0] - x[0]))
            out = out.slice(0, a - start) + text + out.slice(b - start)
        return out
    }

    // A template as a list of `{ text }` (as it reads on the page) and
    // `{ code }` (what goes in a `${}`).
    function segments(node) {
        let t = node.template
        // [start, end) of each literal part, inside its `, ${ and }.
        let ranges = ts.isNoSubstitutionTemplateLiteral(t)
            ? [[t.getStart(sf) + 1, t.end - 1]]
            : [[t.head.getStart(sf) + 1, t.head.end - 2],
                ...t.templateSpans.map(({ literal: l }) =>
                    [l.getStart(sf) + 1, l.end - (ts.isTemplateTail(l) ? 1 : 2)])]
        // The tag reads the raw parts, so their text is the source's.
        let parts = compactParts(ranges.map(([a, b]) => code.slice(a, b)))
        let values = ts.isNoSubstitutionTemplateLiteral(t) ? [] : t.templateSpans.map(s => s.expression)
        let out = []
        parts.forEach((text, i) => {
            let raw = i < values.length && text.endsWith("$")
            out.push({ text: raw ? text.slice(0, -1) : text })
            if (i < values.length) out.push(...valueSegments(values[i], raw))
        })
        return out
    }

    function valueSegments(value, raw) {
        let node = skipParens(value)
        if (raw && isHtml(node, tag)) return segments(node)
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
            return [{ text: raw ? node.text : escapeHtml(node.text) }]
        let type = checker.getTypeAtLocation(value)
        let inlined = inline(node)
        let valueCode = inlined ?? exprCode(value)
        let asIs = inlined ? valueCode : wrap(valueCode, node)
        if (isArray(type)) return [{ code: `${asIs}.join("")` }]
        if (raw || needsNoEscape(type)) return [{ code: valueCode }]
        let helper = mayBeArray(type) ? "$value" : "$esc"
        helpers.add(helper)
        return [{ code: `${helper}(${valueCode})` }]
    }

    let types = type => type.isUnion() ? type.types : [type]
    let isArray = type => types(type).every(t => checker.isArrayType(t) || checker.isTupleType(t))
    let mayBeArray = type => types(type).some(t =>
        t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)
        || checker.isArrayType(t) || checker.isTupleType(t))
    // Escaping can't change what these turn into (undefined does: the tag
    // turns it into "").
    let needsNoEscape = type => types(type).every(t =>
        t.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.Null)
        || (t.isStringLiteral() && escapeHtml(t.value) === t.value))

    // Writes out a call to one of the module's own `const f = (a, b) => expr`,
    // in place: `expr`, with each parameter replaced by its argument. Returns
    // its code, or undefined where that could change what runs. That's when
    // `expr` names anything but its parameters, uses one more than once, or
    // doesn't use one whose argument may do something. Arguments are run in
    // order before the call, and in `expr` where it uses them, which may be
    // never (`b ? s : ""`), so only one argument may do anything (an argument
    // that is a literal or a name does nothing), and `expr` has to run its
    // parameter before anything else (`b`, first in `b ? s : ""`).
    function inline(node) {
        if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return
        let decl = checker.getSymbolAtLocation(node.expression)?.valueDeclaration
        if (!decl || !ts.isVariableDeclaration(decl) || decl.getSourceFile() !== sf
            || !(ts.getCombinedNodeFlags(decl) & ts.NodeFlags.Const)) return
        let fn = decl.initializer && skipParens(decl.initializer)
        if (!fn || !ts.isArrowFunction(fn) || ts.isBlock(fn.body)) return
        let params = fn.parameters
        let args = node.arguments
        if (params.length !== args.length || args.some(ts.isSpreadElement)
            || params.some(p => !ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken)) return
        let symbols = params.map(p => checker.getSymbolAtLocation(p.name))
        // Where each parameter is used in the body.
        let uses = params.map(() => []), other = false
        let visit = n => {
            if (ts.isIdentifier(n)) {
                let i = symbols.indexOf(checker.getSymbolAtLocation(n))
                if (i < 0) other = true
                else uses[i].push(n)
            } else if (ts.isPropertyAccessExpression(n)) visit(n.expression)
            else ts.forEachChild(n, visit)
        }
        visit(fn.body)
        if (other || uses.some(u => u.length > 1)) return
        let doesSomething = a => {
            a = skipParens(a)
            return !(ts.isIdentifier(a) || ts.isLiteralExpression(a) || ts.isNoSubstitutionTemplateLiteral(a)
                || a.kind === ts.SyntaxKind.TrueKeyword || a.kind === ts.SyntaxKind.FalseKeyword
                || a.kind === ts.SyntaxKind.NullKeyword)
        }
        let active = args.flatMap((a, i) => doesSomething(a) ? [i] : [])
        if (active.length > 1) return
        if (active.length === 1) {
            let first = skipParens(fn.body)
            for (;;) {
                if (ts.isConditionalExpression(first)) first = skipParens(first.condition)
                else if (ts.isBinaryExpression(first)) first = skipParens(first.left)
                else if (ts.isPrefixUnaryExpression(first)) first = skipParens(first.operand)
                else break
            }
            if (uses[active[0]][0] !== first) return
        }
        let start = fn.body.getStart(sf)
        let out = code.slice(start, fn.body.end)
        let edits = uses.flatMap((u, i) => u.map(n => [n.getStart(sf), n.end, wrap(exprCode(args[i]), skipParens(args[i]))]))
        for (let [a, b, text] of edits.sort((x, y) => y[0] - x[0]))
            out = out.slice(0, a - start) + text + out.slice(b - start)
        return `(${out})`
    }

    function templateCode(node) {
        let out = "", text = ""
        for (let s of segments(node)) {
            if (s.text != null) { text += s.text; continue }
            out += literalText(text) + "${" + s.code + "}"
            text = ""
        }
        return "`" + out + literalText(text) + "`"
    }

    let edits = []
    let visit = node => {
        if (isHtml(node, tag)) edits.push([node.getStart(sf), node.end, templateCode(node)])
        else ts.forEachChild(node, visit)
    }
    visit(sf)
    if (!edits.length) return null
    for (let [a, b, text] of edits.sort((x, y) => y[0] - x[0]))
        code = code.slice(0, a) + text + code.slice(b)
    if (helpers.size) {
        let names = [...helpers].sort().map(h => `${h.slice(1)} as ${h}`).join(", ")
        code = `import { ${names} } from ${JSON.stringify(runtime)}\n` + code
    }
    return code
}

// A TypeScript program for the project whose tsconfig.json is `configPath`,
// so the checker knows what's in the other modules. `compile` compiles one
// module, from `code` (Vite's copy of it) rather than the file.
export function project(configPath, { runtimePath } = {}) {
    let config = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: d => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n")) },
    })
    let host = ts.createCompilerHost(config.options)
    let given = new Map(), parsed = new Map()
    host.getSourceFile = (file, language) => {
        let text = given.get(file) ?? ts.sys.readFile(file)
        if (text == null) return
        let p = parsed.get(file)
        if (p?.text !== text) parsed.set(file, p = { text, sf: ts.createSourceFile(file, text, language, true) })
        return p.sf
    }
    let program
    runtimePath ??= dirname(configPath) + "/compiler/runtime.ts"
    return {
        compile(code, file) {
            if (!code.includes("html`")) return null
            given.set(file, code)
            let roots = config.fileNames.includes(file) ? config.fileNames : [...config.fileNames, file]
            program = ts.createProgram(roots, config.options, host, program)
            let runtime = relative(dirname(file), runtimePath)
            if (!runtime.startsWith(".")) runtime = "./" + runtime
            return compileSource(program.getSourceFile(file), program.getTypeChecker(), { runtime })
        },
    }
}

// The Vite plugin. It runs before the types are stripped, on the app's own
// modules. `tsconfig` is the project's, if it isn't in Vite's root.
export default function compileHtmlPlugin({ tsconfig } = {}) {
    let compiler
    return {
        name: "compile-html",
        enforce: "pre",
        configResolved(config) {
            compiler = project(tsconfig ?? config.root + "/tsconfig.json")
        },
        transform(code, id) {
            let file = id.split("?")[0]
            if (file.includes("/node_modules/") || !/\.[cm]?tsx?$/.test(file)) return
            let out = compiler.compile(code, file)
            // The line numbers move, so there's no source map for it.
            return out == null ? undefined : { code: out, map: { mappings: "" } }
        },
    }
}
