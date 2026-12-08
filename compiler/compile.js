// Compiles the components in a .tsx file, written as tsx-action's are, into
// code whose instances hold no closures. A component's functions, and the
// code in its markup, are lifted out of it to module level as plain
// functions, made once, that take an instance's context `$` as their first
// argument. The context is one plain object; each of the component's
// variables that lifted code reads becomes a field of it (`count` becomes
// `$.count`). A call `save(patch)` becomes `save($, patch)`, and a function
// passed on as a value (`setTimeout(ring, ...)`) becomes
// `(...$a) => ring($, ...$a)`, made only then. The
// markup becomes a <template>, the nodes the code touches are found by their
// path from its root (or, where that can't be counted, by an `x` attribute
// that getXElements collects), and event handlers become
// `_click="name"` attributes that look the function up in the component's
// table. What the markup shows becomes a spec of lifted getters, made once,
// and what it shows that nothing can change is written once and forgotten.
//
//   export default function Timer(props: { id: number }, { update, onMount, onDestroy }: Life) {
//       let state = "stopped" as TimerState
//       let clock!: HTMLButtonElement
//       onDestroy(stop)
//       function toggle() { ... }
//       return <article>
//           <button ref={clock} onclick={toggle} hidden={busy}>{label}</button>
//           {open && <Settings onClose={() => open = false} />}
//           {items.map(item => <li key={item.id}>{item.name}</li>)}
//       </article>
//   }
//
// - `name={expr}` sets an attribute or property, `{expr}` text.
// - `onclick={handler}` (lowercase) is a DOM event: `handler(event, element)`.
// - `ref={variable}` puts the element in the variable.
// - `{cond && <X/>}`, `{cond ? <X/> : <Y/>}` and `{list.map(x => <X key={...}/>)}`
//   are blocks. A block holds one element or one component. A list item can't
//   hold another list or a ref. A handler in a list item may use the item
//   (`onclick={() => remove(item)}`): it's lifted out once, and finds its
//   item from the element (`itemOf`), which the list keeps it on.
// - `innerHTML={html}` sets an element's HTML (an SVG made as a string); the
//   element has nothing else between its tags.
// - On a component, an `onSomething={fn}` prop updates this component after
//   `fn` runs. Props are read once, when the component is made.
// - A component has one top-level element, or a <>fragment</> if it is only
//   ever mounted (`mount(document.body, App)`).
// - Its Life is destructured. `onMount(fn)` and `onDestroy(fn)` are
//   statements of their own at the top of the component.
// - A component's functions can't use `arguments`, which the context would
//   shift. `$` is the compiler's.
// - Content between a component's tags (`<Help>...</Help>`) is the writer's
//   markup, with its bindings and handlers, shown where the component puts
//   `{props.children}`.
// - Code run from the markup updates the component afterwards; anything else
//   (a timeout, a tick) calls `update()`.
//
// JSX anywhere else is an error, since nothing would compile it.

import ts from "typescript"

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
const identifier = /^[A-Za-z_$][\w$]*$/
// A line break in a template literal's source, after a backslash, adds nothing to the string.
const lineBreak = "\u0000"
// Elements whose children the HTML parser may move or drop, so a child's
// place in the template isn't its place in the copy.
const unsafeParents = new Set(["table", "thead", "tbody", "tfoot", "tr", "colgroup", "select", "optgroup", "option", "datalist",
    "pre", "textarea", "listing", "title", "script", "style", "template", "noscript", "iframe", "p"])
// What the compiled code imports from the runtime, which a lifted function mustn't hide.
const runtimeNames = ["Bound", "after", "clone", "each", "fill", "follow", "itemOf", "on", "once", "template", "update", "when", "withContent"]

// With `debug`, the context's fields keep their variables' names.
export function compile(source, { file = "Component.tsx", runtime = "../compiler/runtime.ts", debug = false } = {}) {
    let sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    let m = new Module(sf, file, debug)
    let edits = []
    for (let statement of sf.statements) {
        if (!ts.isFunctionDeclaration(statement) || !statement.body) continue
        let last = statement.body.statements.at(-1)
        if (last && ts.isReturnStatement(last) && last.expression && isJsx(unparen(last.expression))) {
            m.component(statement, last, edits)
        }
    }
    let visit = node => {
        if (isJsx(node) && !m.consumed.has(node)) m.fail(node, "JSX only goes in what a component returns")
        ts.forEachChild(node, visit)
    }
    visit(sf)
    if (!m.templates.length) return source

    if (m.events.size) m.use("on")
    let header = [`import { ${[...m.runtime].sort().join(", ")} } from ${JSON.stringify(runtime)}`, ""]
    if (m.events.size) header.push(`on(${[...m.events].map(e => JSON.stringify(e)).join(", ")})`, "")
    m.templates.forEach((html, i) => header.push(`let $t${i} = template(\`${html}\`)`))
    header.push("")
    m.specs.forEach(spec => header.push(`let ${spec.name} = ${spec.code}`))
    let imports = sf.statements.filter(ts.isImportDeclaration)
    let at = imports.length ? imports.at(-1).end : 0
    edits.push([at, at, (at ? "\n\n" : "") + header.join("\n") + (at ? "" : "\n\n")])

    let out = source
    for (let [start, end, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + text + out.slice(end)
    return out
}

// A type checker for the one file, for what each name refers to.
function checkerFor(sf) {
    let host = {
        getSourceFile: name => name === sf.fileName ? sf : undefined,
        getDefaultLibFileName: () => "lib.d.ts",
        writeFile() { },
        getCurrentDirectory: () => "",
        getCanonicalFileName: name => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
        fileExists: name => name === sf.fileName,
        readFile: () => undefined,
    }
    let options = { noLib: true, noResolve: true, jsx: ts.JsxEmit.Preserve, types: [] }
    return ts.createProgram([sf.fileName], options, host).getTypeChecker()
}

class Module {
    constructor(sf, file, debug) {
        this.sf = sf
        this.file = file
        this.debug = debug
        this.checker = checkerFor(sf)
        this.templates = []
        this.specs = []
        this.events = new Set()
        this.runtime = new Set(["template"])
        this.counts = {}
        this.consumed = new Set()
        this.taken = this.moduleNames()
        this.tables = 0
    }

    fail(node, message) {
        let { line, character } = this.sf.getLineAndCharacterOfPosition(node.getStart(this.sf))
        throw new Error(`${this.file}:${line + 1}:${character + 1}: ${message}`)
    }

    text(node) {
        return node.getText(this.sf)
    }

    use(...names) {
        for (let name of names) this.runtime.add(name)
    }

    next(prefix) {
        let n = this.counts[prefix] ?? 0
        this.counts[prefix] = n + 1
        return `${prefix}${n}`
    }

    // --- Names ---

    // What a name refers to.
    resolve(id) {
        let p = id.parent
        if (p && ts.isShorthandPropertyAssignment(p) && p.name === id) return this.checker.getShorthandAssignmentValueSymbol(p)
        return this.checker.getSymbolAtLocation(id)
    }

    // The names a function lifted to module level mustn't take: the module's
    // own, the runtime's, and the globals the file uses.
    moduleNames() {
        let taken = new Set(runtimeNames)
        for (let s of this.sf.statements) {
            if (ts.isImportDeclaration(s)) {
                let clause = s.importClause
                if (clause?.name) taken.add(clause.name.text)
                let bindings = clause?.namedBindings
                if (bindings && ts.isNamespaceImport(bindings)) taken.add(bindings.name.text)
                else if (bindings) for (let el of bindings.elements) taken.add(el.name.text)
            } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) {
                taken.add(s.name.text)
            } else if (ts.isVariableStatement(s)) {
                for (let d of s.declarationList.declarations) for (let id of bindingNames(d.name)) taken.add(id.text)
            }
        }
        let visit = node => {
            if (skipped(node)) return
            if (ts.isIdentifier(node)) {
                if (node.text === "$") this.fail(node, "$ is the compiler's: it's the context lifted code is given")
                if (!isPropertyName(node) && !this.resolve(node)) taken.add(node.text)
            }
            ts.forEachChild(node, visit)
        }
        visit(this.sf)
        return taken
    }

    // `name`, or `name$1` if that's taken.
    claim(name) {
        let as = name
        for (let i = 1; this.taken.has(as); i++) as = `${name}$${i}`
        this.taken.add(as)
        return as
    }

    // A generated name: `click0`, `click1`...
    fresh(prefix) {
        let as
        do as = this.next(prefix); while (this.taken.has(as))
        this.taken.add(as)
        return as
    }

    // Calls `fn` with each name used as a value in `node`.
    names(node, fn) {
        let visit = n => {
            if (skipped(n)) return
            if (ts.isIdentifier(n) && !isPropertyName(n)) fn(n)
            ts.forEachChild(n, visit)
        }
        visit(node)
    }

    // --- Rewriting ---

    // A variable of the component, as a field of the context.
    field(symbol) {
        return `$.${this.cx.fields.get(symbol)}`
    }

    // A node's code, with the component's names rewritten for lifted code.
    code(node) {
        return this.rewrite(node.getStart(this.sf), node.end, [node])
    }

    rewrite(start, end, roots) {
        let edits = []
        for (let root of roots) this.names(root, id => edits.push(...this.edits(id)))
        let text = this.sf.text.slice(start, end)
        // From the end, and where two start together, the insertion last, so
        // that it goes before the other.
        edits.sort((a, b) => b[0] - a[0] || (b[1] - b[0]) - (a[1] - a[0]))
        for (let [s, e, t] of edits) text = text.slice(0, s - start) + t + text.slice(e - start)
        return text
    }

    // How a name changes in lifted code, which has the context in `$`.
    edits(id) {
        let cx = this.cx
        let s = this.resolve(id)
        if (!s) return []
        let p = id.parent
        let shorthand = ts.isShorthandPropertyAssignment(p) && p.name === id
        let at = [id.getStart(this.sf), id.end]
        let replace = to => [[...at, shorthand ? `${id.text}: ${to}` : to]]
        if (cx.vars.has(s)) return cx.captured.has(s) ? replace(this.field(s)) : []
        let name, value
        if (cx.fns.has(s)) {
            name = cx.fns.get(s).as
            value = `(...$a) => ${name}($, ...$a)`
        } else if (cx.life.has(s)) {
            let what = cx.life.get(s)
            if (what !== "update") this.fail(id, `${what}(fn) goes at the top of a component, as a statement of its own`)
            this.use("update")
            name = "update"
            value = "() => update($)"
        } else return []
        // Called, it's given the context first; passed on, it's a function that does that.
        if (ts.isCallExpression(p) && p.expression === id) {
            let args = p.arguments
            return [[...at, name], [args.pos, args.pos, args.length ? "$, " : "$"]]
        }
        return replace(bare(id) ? value : `(${value})`)
    }

    // `function name($, ...params) body`, from a function or arrow function,
    // lifted out to module level.
    lifted(name, fn) {
        if (fn.asteriskToken) this.fail(fn, "a generator can't be lifted out of a component")
        noArguments(this, fn)
        let indent = indentOf(this.sf.text, fn.getStart(this.sf))
        let async = fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) ? "async " : ""
        let types = fn.typeParameters ? `<${fn.typeParameters.map(t => this.text(t)).join(", ")}>` : ""
        let params = this.rewrite(fn.parameters.pos, fn.parameters.end, fn.parameters).trim()
        let type = fn.type ? `: ${this.text(fn.type)}` : ""
        let body = ts.isBlock(fn.body) ? dedent(this.code(fn.body), indent)
            : `{\n    return ${dedent(this.code(fn.body), indent)}\n}`
        return `${async}function ${name}${types}(${params ? `$, ${params}` : "$"})${type} ${body}`
    }

    // Code written in place as a handler or a hook (`() => open = true`, or
    // `props.onClose`), lifted out as a function that takes the context first.
    callable(name, expr) {
        let e = unparen(expr)
        if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return this.lifted(name, e)
        let code = this.code(e)
        if (!ts.isIdentifier(e) && !ts.isPropertyAccessExpression(e)) code = `(${code})`
        return `function ${name}($, ...$a) {\n    return ${code}(...$a)\n}`
    }

    // The comments before a statement, at the indent of the code they go with.
    comments(node, indent) {
        let ranges = ts.getLeadingCommentRanges(this.sf.text, node.getFullStart()) ?? []
        return ranges.map(r => this.sf.text.slice(r.pos, r.end).split("\n").map(l => indent + l.trim()).join("\n") + "\n").join("")
    }

    // --- Components ---

    // Rewrites a component: its functions and handlers go to module level,
    // taking the context, and what's left makes the context and the element.
    component(fn, ret, edits) {
        let params = fn.parameters
        if (params.length > 2) this.fail(params[2], "a component takes its props and its Life")
        let cx = this.cx = {
            vars: new Map(), fns: new Map(), life: new Map(), captured: new Set(), assigned: new Set(), refs: new Set(),
            hooks: { $mount: [], $destroy: [] }, on: [], lifted: [],
        }

        let [props, life] = params
        if (life) {
            if (!ts.isObjectBindingPattern(life.name)) this.fail(life, "destructure the Life: { update, onMount, onDestroy }: Life")
            for (let el of life.name.elements) {
                let what = (el.propertyName ?? el.name).getText(this.sf)
                if (!["update", "onMount", "onDestroy"].includes(what) || !ts.isIdentifier(el.name) || el.dotDotDotToken || el.initializer) {
                    this.fail(el, "a Life has update, onMount and onDestroy")
                }
                cx.life.set(this.resolve(el.name), what)
            }
        }
        if (props) for (let id of bindingNames(props.name)) cx.vars.set(this.resolve(id), id.text)
        // The props, when they're one object.
        cx.props = props && ts.isIdentifier(props.name) ? this.resolve(props.name) : null
        cx.propsParam = props

        // What's in the component: functions to lift, hooks, and the rest,
        // which runs for each instance.
        let setup = []
        for (let s of fn.body.statements) {
            if (s === ret) continue
            if (ts.isFunctionDeclaration(s) && s.name && s.body) {
                if (s.asteriskToken) this.fail(s, "a generator can't be lifted out of a component")
                cx.fns.set(this.resolve(s.name), { node: s, fn: s, name: s.name.text })
                continue
            }
            let fnInit = liftable(s)
            if (fnInit) {
                let name = s.declarationList.declarations[0].name
                cx.fns.set(this.resolve(name), { node: s, fn: fnInit, name: name.text })
                continue
            }
            let hook = this.hook(s)
            if (hook) {
                cx.hooks[hook.kind].push(hook.arg)
                continue
            }
            if (ts.isVariableStatement(s)) {
                for (let d of s.declarationList.declarations) for (let id of bindingNames(d.name)) cx.vars.set(this.resolve(id), id.text)
            }
            setup.push(s)
        }
        for (let f of cx.fns.values()) f.as = this.claim(f.name)

        // What lifted code reads of the component's variables goes in the context.
        let lifted = [ret, ...[...cx.fns.values()].map(f => f.node), ...cx.hooks.$mount, ...cx.hooks.$destroy]
        for (let node of lifted) this.names(node, id => {
            let s = this.resolve(id)
            if (cx.vars.has(s)) cx.captured.add(s)
        })
        this.findAssigned(fn.body)
        // Each one's field: `a`, `b`... since a minifier keeps property
        // names, or with `debug`, the variable's name.
        cx.fields = new Map()
        for (let [s, name] of cx.vars) if (cx.captured.has(s)) cx.fields.set(s, this.debug ? name : shortName(cx.fields.size))

        // The markup.
        let jsx = unparen(ret.expression)
        let nodes = ts.isJsxFragment(jsx) ? this.children(jsx) : [this.element(jsx)]

        let f = this.fragment(nodes, null)

        // Its hooks.
        for (let kind of ["$mount", "$destroy"]) {
            let names = cx.hooks[kind].map(arg => {
                let g = ts.isIdentifier(arg) && cx.fns.get(this.resolve(arg))
                if (g) return g.as
                let name = this.fresh(kind)
                cx.lifted.push(this.callable(name, arg))
                return name
            })
            if (!names.length) continue
            let name = names[0]
            if (names.length > 1) {
                name = this.fresh(kind)
                cx.lifted.push(`function ${name}($) {\n${names.map(n => `    ${n}($)`).join("\n")}\n}`)
            }
            cx.on.push(`${kind}: ${name}`)
        }

        // What each instance runs.
        let indent = indentOf(this.sf.text, ret.getStart(this.sf))
        let gen = text => text.replace(/\n/g, "\n" + indent)
        let table = `$on${this.tables++}`
        let fields = [`$on: ${table}`, ...[...cx.fields.values()].map(name => `${name}: undefined`), "$bound: undefined"]
        let lines = [gen(`let $ = ${objectLiteral(fields)}`)]
        let paramText = ""
        if (props) {
            if (ts.isIdentifier(props.name)) {
                paramText = this.text(props)
                if (cx.captured.has(this.resolve(props.name))) lines.push(`${this.field(this.resolve(props.name))} = ${props.name.text}`)
            } else {
                paramText = `$props${props.type ? `: ${this.text(props.type)}` : ""}${props.initializer ? ` = ${this.text(props.initializer)}` : ""}`
                lines.push(...this.destructure(props.name, "$props"))
            }
        }
        if (f.host) paramText = `${paramText || "$props"}, $host`
        for (let s of setup) {
            let comments = this.comments(s, indent).trimStart()
            let code = ts.isVariableStatement(s) ? this.declaration(s) : [this.code(s)]
            if (code.length && comments) code[0] = comments + indent + code[0]
            lines.push(...code)
        }
        lines.push(f.host ? `let $root = $host, $x = fill($host, $t${f.t})` : `let [$root, $x] = clone($t${f.t})`)
        lines.push(...f.refs)
        if (f.once) {
            this.use("once")
            lines.push(`once($, $root, $x, ${f.once})`)
        }
        this.use("Bound", f.host ? "fill" : "clone")
        lines.push(`$.$bound = new Bound($, $root, $x, ${f.b})`, "$root.app = $", "$.$bound.update()", "return $root")

        let head = this.sf.text.slice(fn.getStart(this.sf), params.pos)
        let tail = this.sf.text.slice(params.end, fn.body.getStart(this.sf))
        let component = `${head}${paramText}${tail}{\n${indent}${lines.join("\n" + indent)}\n}`
        edits.push([fn.getStart(this.sf), fn.end, component])

        // Before it, what it lifted out.
        let out = []
        for (let f of cx.fns.values()) out.push(this.lift(f))
        out.push(...cx.lifted)
        out.push(`let ${table} = ${objectLiteral(cx.on)}`)
        let comments = ts.getLeadingCommentRanges(this.sf.text, fn.getFullStart()) ?? []
        let at = comments.length ? comments[0].pos : fn.getStart(this.sf)
        edits.push([at, at, out.join("\n\n") + "\n\n"])
    }

    // `onMount(fn)` or `onDestroy(fn)`, as a statement of its own.
    hook(s) {
        if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression)) return
        let call = s.expression
        if (!ts.isIdentifier(call.expression)) return
        let what = this.cx.life.get(this.resolve(call.expression))
        if (what !== "onMount" && what !== "onDestroy") return
        if (call.arguments.length !== 1) this.fail(call, `${what}(fn) takes one function`)
        return { kind: what === "onMount" ? "$mount" : "$destroy", arg: call.arguments[0] }
    }

    // A component's function, lifted out to module level.
    lift(f) {
        return this.comments(f.node, "") + this.lifted(f.as, f.fn)
    }

    // A variable statement in the component: a variable lifted code reads is
    // set on the context, and the rest stay as they are.
    declaration(s) {
        let flags = s.declarationList.flags
        let keyword = flags & ts.NodeFlags.Const ? "const" : flags & ts.NodeFlags.Let ? "let" : "var"
        let out = []
        for (let d of s.declarationList.declarations) {
            if (!ts.isIdentifier(d.name)) {
                if (!d.initializer) this.fail(d, "a destructuring needs a value")
                out.push(...this.destructure(d.name, this.code(d.initializer)))
            } else if (this.cx.captured.has(this.resolve(d.name))) {
                if (d.initializer) out.push(`${this.field(this.resolve(d.name))} = ${this.code(d.initializer)}`)
            } else {
                let type = d.type ? `${d.exclamationToken ? "!" : ""}: ${this.text(d.type)}` : ""
                out.push(`${keyword} ${d.name.text}${type}${d.initializer ? ` = ${this.code(d.initializer)}` : ""}`)
            }
        }
        return out
    }

    // `let { a, b } = from` as an assignment: `;({ a: $.a, b } = from)`, after
    // `let b` for a name that stays in the component.
    destructure(pattern, from) {
        let locals = bindingNames(pattern).filter(id => !this.cx.captured.has(this.resolve(id))).map(id => id.text)
        let lines = locals.length ? [`let ${locals.join(", ")}`] : []
        lines.push(`;(${this.target(pattern)} = ${from})`)
        return lines
    }

    target(name) {
        if (ts.isIdentifier(name)) return this.cx.captured.has(this.resolve(name)) ? this.field(this.resolve(name)) : name.text
        let value = el => (el.dotDotDotToken ? "..." : "") + this.target(el.name) + (el.initializer ? ` = ${this.code(el.initializer)}` : "")
        if (ts.isObjectBindingPattern(name)) {
            return `{ ${name.elements.map(el => el.dotDotDotToken ? value(el)
                : `${el.propertyName ? this.code(el.propertyName) : el.name.text}: ${value(el)}`).join(", ")} }`
        }
        return `[${name.elements.map(el => ts.isOmittedExpression(el) ? "" : value(el)).join(", ")}]`
    }

    // The component's variables that are assigned after they're declared.
    findAssigned(body) {
        let mark = target => {
            target = unparen(target)
            if (ts.isIdentifier(target)) {
                let s = this.resolve(target)
                if (this.cx.vars.has(s)) this.cx.assigned.add(s)
            } else if (ts.isObjectLiteralExpression(target) || ts.isArrayLiteralExpression(target)) {
                this.names(target, id => mark(id))
            }
        }
        let visit = n => {
            if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
                && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) mark(n.left)
            else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n))
                && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) mark(n.operand)
            else if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) mark(n.initializer)
            ts.forEachChild(n, visit)
        }
        visit(body)
    }

    // Whether an expression's value can't change: it reads only literals,
    // module constants, the component's variables that are never reassigned,
    // its props and a keyless list's item, with no calls or other property reads.
    fixed(node, scope) {
        let ok = true
        let visit = n => {
            if (!ok) return
            n = unparen(n)
            if (ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n)) return visit(n.expression)
            if (ts.isStringLiteral(n) || ts.isNumericLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)
                || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(n.kind)) return
            if (ts.isTemplateExpression(n)) return n.templateSpans.forEach(span => visit(span.expression))
            if (ts.isConditionalExpression(n)) return [n.condition, n.whenTrue, n.whenFalse].forEach(visit)
            if (ts.isPrefixUnaryExpression(n) && ![ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(n.operator)) return visit(n.operand)
            if (ts.isBinaryExpression(n) && !(n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
                && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment)) return [n.left, n.right].forEach(visit)
            // Props are read once, so what's read of them doesn't change.
            if (ts.isPropertyAccessExpression(n) && !n.questionDotToken) {
                let root = n
                while (ts.isPropertyAccessExpression(root)) root = root.expression
                if (ts.isIdentifier(root) && this.resolve(root) === this.cx.props && !this.cx.assigned.has(this.cx.props)) return
            }
            if (ts.isIdentifier(n)) {
                let s = this.resolve(n)
                if (this.cx.vars.has(s) && !this.cx.assigned.has(s) && !this.cx.refs.has(s)) return
                if (scope?.fixed?.has(n.text)) return
                let d = s?.valueDeclaration
                if (d && ts.isVariableDeclaration(d) && d.parent.flags & ts.NodeFlags.Const && d.parent.parent.parent === this.sf) return
            }
            ok = false
        }
        visit(node)
        return ok
    }

    // --- JSX into nodes ---

    element(node) {
        this.consumed.add(node)
        let open = ts.isJsxElement(node) ? node.openingElement : node
        let tag = this.text(open.tagName)
        let component = /^[A-Z]/.test(tag)
        let attrs = [], key = null
        for (let p of open.attributes.properties) {
            if (ts.isJsxSpreadAttribute(p)) this.fail(p, "{...spread} can't be compiled")
            let name = this.text(p.name)
            let init = p.initializer
            if (!init) {
                attrs.push({ kind: "static", name, value: true })
                continue
            }
            if (ts.isStringLiteral(init)) {
                attrs.push({ kind: "static", name, value: this.text(init).slice(1, -1) })
                continue
            }
            if (!init.expression) this.fail(p, `${name}={} is empty`)
            let expr = init.expression
            if (name === "key") key = expr
            else if (name === "ref") {
                let s = ts.isIdentifier(expr) && this.resolve(expr)
                if (component || !this.cx.vars.has(s)) this.fail(p, "ref={variable} goes on an element, with a variable of the component")
                this.cx.refs.add(s)
                attrs.push({ kind: "ref", name: expr.text, field: this.field(s) })
            } else if (!component && /^on[a-z]/.test(name)) attrs.push({ kind: "event", name: name.slice(2), expr })
            else attrs.push({ kind: "dynamic", name, expr })
        }
        let children = ts.isJsxElement(node) ? this.children(node) : []
        return { type: "element", tag, attrs, children, component, key, node }
    }

    children(parent) {
        if (ts.isJsxFragment(parent)) this.consumed.add(parent)
        let nodes = []
        for (let child of parent.children) {
            if (ts.isJsxText(child)) {
                let value = cleanText(child.text)
                if (value) nodes.push({ type: "text", value })
                // Where JSX drops a line break, the template's source breaks its line.
                else if (/\n/.test(child.text)) nodes.push({ type: "text", value: lineBreak })
            } else if (ts.isJsxExpression(child)) {
                if (child.expression) nodes.push(...this.expression(unparen(child.expression)))
            } else if (ts.isJsxFragment(child)) {
                nodes.push(...this.children(child))
            } else {
                nodes.push(this.element(child))
            }
        }
        return nodes
    }

    // `{...}` in the markup: a block, or text.
    expression(e) {
        if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
            return [{ type: "text", value: e.text.replace(/&/g, "&amp;").replace(/</g, "&lt;") }]
        }
        if (isJsx(e)) return ts.isJsxFragment(e) ? this.children(e) : [this.element(e)]
        if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && isJsx(unparen(e.right))) {
            return [{ type: "if", test: e.left, yes: this.side(e.right), no: null, node: e }]
        }
        if (ts.isConditionalExpression(e) && (isJsx(unparen(e.whenTrue)) || isJsx(unparen(e.whenFalse)))) {
            let yes = this.side(e.whenTrue), no = this.side(e.whenFalse)
            if (!yes) return [{ type: "if", test: e.condition, not: true, yes: no, no: null, node: e }]
            return [{ type: "if", test: e.condition, yes, no, node: e }]
        }
        let each = this.map(e)
        if (each) return [each]
        if (this.isChildren(e)) return [{ type: "slot", expr: e, node: e }]
        return [{ type: "expr", expr: e }]
    }

    // `props.children`, or `children` destructured from the props: where the
    // content between the component's tags goes.
    isChildren(e) {
        if (ts.isPropertyAccessExpression(e) && e.name.text === "children" && ts.isIdentifier(e.expression)) {
            return !!this.cx.props && this.resolve(e.expression) === this.cx.props
        }
        if (!ts.isIdentifier(e) || e.text !== "children") return false
        let d = this.resolve(e)?.valueDeclaration
        let props = this.cx.propsParam
        return !!d && !!props && ts.isBindingElement(d) && d.pos >= props.pos && d.end <= props.end
    }

    // One side of `&&` or `? :`: JSX, or nothing (null, undefined, false).
    side(e) {
        e = unparen(e)
        if (isJsx(e)) return ts.isJsxFragment(e) ? this.children(e) : [this.element(e)]
        if (e.kind === ts.SyntaxKind.NullKeyword || e.kind === ts.SyntaxKind.FalseKeyword
            || (ts.isIdentifier(e) && e.text === "undefined")) return null
        this.fail(e, "a block's other side is JSX or null")
    }

    // `list.map((item, i) => <X key={...} />)`
    map(e) {
        if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression) || e.expression.name.text !== "map") return
        let fn = e.arguments[0]
        if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return
        let body = fn.body
        if (ts.isBlock(body)) {
            let only = body.statements.length === 1 && body.statements[0]
            body = only && ts.isReturnStatement(only) && only.expression
            if (!body) return
        }
        body = unparen(body)
        if (!isJsx(body) || ts.isJsxFragment(body)) return
        let item = this.element(body)
        let [pattern, index] = fn.parameters
        if (!pattern) this.fail(fn, "list.map(item => ...) needs its item")
        return {
            type: "each",
            list: e.expression.expression,
            pattern,
            index: index ? this.text(index.name) : null,
            indexName: index?.name,
            key: item.key,
            children: [item],
            node: e,
        }
    }

    // --- Nodes into specs ---

    // A lifted getter: given the context, and in a list the item and its
    // index. `wrap` changes the code it returns.
    getter(scope, expr, wrap = code => code) {
        let code = wrap(this.code(expr))
        if (code.startsWith("{")) code = `(${code})`
        return `${arrow(scope)} => ${code}`
    }

    // A binding of an element's attribute or text, written once if nothing
    // can change it.
    // `at`: its node in the spec, its path from the template's root (the
    // index of each child on the way) where that can be counted, else its
    // `x` name ("" for the root). By its path, an update finds it from the
    // root, so that an instance keeps the root rather than each node it
    // writes, and a copy of a template whose nodes all have paths isn't
    // searched for its `x` names.
    bind(f, at, what, expr) {
        let getter = this.getter(f.scope, expr)
        ;(this.fixed(expr, f.scope) ? f.once : f.entries).push(`[${at}, ${JSON.stringify(what)}, ${getter}]`)
    }

    // A placeholder <template> for what goes in at `place` (null if its
    // place can't be counted), and how its spec entry names it.
    placeholder(place, prefix) {
        if (place) return { at: `[${place}]`, html: "<template></template>" }
        let x = this.next(prefix)
        return { at: `"${x}"`, html: `<template x="${x}"></template>` }
    }

    // A block's anchor: a comment in the template where its place can be
    // counted, else a placeholder the runtime swaps for one.
    anchor(place) {
        return place ? { at: `[${place}]`, html: "<!---->" } : this.placeholder(null, "b")
    }

    // A template and its spec: the component's own, or a block's (in
    // `scope`, which names a list's item and index).
    // `many`: the content between a component's tags, which can be any
    // number of nodes.
    fragment(nodes, scope, many = false) {
        let single = !many && nodes.length === 1 && nodes[0].type === "element" && !nodes[0].component
        if (scope && !single && !many) this.fail(nodes[0]?.node ?? this.sf, "a block holds one element or one component")
        let f = { refs: [], entries: [], once: [], scope, host: !single, named: new Set() }
        // Its template comes before those of the blocks in it.
        f.t = this.templates.push("") - 1
        // Paths are from the root, so a template needs one, and the content
        // between a component's tags has none of its own.
        let html = single ? this.html(f, nodes[0], true, f.scope?.content ? null : []) : this.nodes(f, nodes, null)
        this.templates[f.t] = html.replace(/[\\`]|\$\{/g, m => "\\" + m).replaceAll(lineBreak, "\\\n")
        // Its spec comes after those of the blocks in it, which it names.
        f.b = this.spec(`$b`, f.entries)
        if (f.once.length) f.once = this.spec(`$o`, f.once)
        else f.once = null
        return f
    }

    spec(prefix, entries) {
        let name = this.next(prefix)
        let code = entries.length ? `[\n${entries.map(e => "    " + e.replace(/\n/g, "\n    ") + ",").join("\n")}\n]` : "[]"
        this.specs.push({ name, code })
        return name
    }

    // `path`: the parent's, if its children's places can be counted.
    nodes(f, nodes, path) {
        let html = "", index = 0, text = false
        // A child's path, until a block, slot or component, which can put
        // any number of nodes in and so move the ones after it.
        let at = () => path && [...path, index]
        let one = () => {
            index++
            text = false
        }
        for (let i = 0; i < nodes.length;) {
            let node = nodes[i]
            if (node.type === "text" || node.type === "expr") {
                let run = []
                while (i < nodes.length && (nodes[i].type === "text" || nodes[i].type === "expr")) run.push(nodes[i++])
                let exprs = run.filter(n => n.type === "expr")
                let statics = run.filter(n => n.type === "text" && n.value !== lineBreak)
                let place = at()
                // Where its place can be counted, a run of text and values is
                // the one text node the parser makes of it, in the template,
                // and its binding writes the whole run. The template holds
                // its text, or a space so that there's a node. Beside an
                // entity, the parsed text isn't the source's, so each value
                // is a placeholder swapped for a node of its own.
                if (place && exprs.length && !statics.some(n => n.value.includes("&"))) {
                    html += run.map(n => n.type === "text" ? n.value : "").join("") + (statics.length ? "" : " ")
                    let parts = run.filter(n => n.value !== lineBreak)
                    let code = parts.length === 1 ? this.code(exprs[0].expr)
                        : parts.map(n => n.type === "expr" ? `((${this.code(n.expr)}) ?? "")` : JSON.stringify(n.value.replaceAll(lineBreak, ""))).join(" + ")
                    // A string, even if the first part is a number.
                    if (parts.length > 1 && parts[0].type === "expr") code = `"" + ${code}`
                    if (code.startsWith("{")) code = `(${code})`
                    let fixed = exprs.every(n => this.fixed(n.expr, f.scope))
                    ;(fixed ? f.once : f.entries).push(`[[${place}], "data", ${arrow(f.scope)} => ${code}]`)
                    one()
                    continue
                }
                for (let n of run) {
                    if (n.type === "text") {
                        html += n.value
                        // A run of text is one node; a line break the
                        // template's source drops is none.
                        if (n.value !== lineBreak && !text) {
                            index++
                            text = true
                        }
                        continue
                    }
                    // Named by its `x`: a placeholder the runtime swaps for a
                    // text node, where a path would name the node itself.
                    let p = this.placeholder(null, "t")
                    this.bind(f, p.at, "data", n.expr)
                    html += p.html
                    one()
                }
                continue
            }
            i++
            let place = at()
            one()
            if (node.type === "slot" || node.type === "if" || node.type === "each" || node.type === "element" && node.component) path = null
            if (node.type === "slot") {
                if (f.scope) this.fail(node.node, "{props.children} can't go in a block or in content")
                if (!this.fixed(node.expr, null)) this.fail(node.node, "{props.children} needs props that are never reassigned")
                let p = this.placeholder(place, "s")
                f.once.push(`[${p.at}, "slot", ${this.getter(null, node.expr)}]`)
                html += p.html
            } else if (node.type === "element" && node.component) {
                let p = this.placeholder(place, "c")
                f.entries.push(`[${p.at}, "child", ${this.make([node], f.scope)}]`)
                html += p.html
            } else if (node.type === "element") {
                html += this.html(f, node, false, place)
            } else if (node.type === "if") {
                let p = this.anchor(place)
                this.use("when")
                let args = [this.getter(f.scope, node.test, test => node.not ? `!(${test})` : test), this.make(node.yes, f.scope)]
                if (node.no) args.push(this.make(node.no, f.scope))
                f.entries.push(`[${p.at}, when(${args.join(", ")})]`)
                html += p.html
            } else if (node.type === "each") {
                if (f.scope?.each) this.fail(node.node, "a list item can't hold another list")
                let p = this.anchor(place)
                this.use("each")
                let pattern = this.text(node.pattern.name)
                let params = node.index ? `${pattern}, ${node.index}` : pattern
                // Without a key, an item is its own key, so it never changes.
                let names = bindingNames(node.pattern.name)
                // What the item and index are, for the checker to tell them from
                // a name in a handler that only looks the same.
                let symbols = new Set([...names, ...(node.indexName ? bindingNames(node.indexName) : [])].map(id => this.resolve(id)))
                let scope = { params, each: true, symbols, fixed: new Set(node.key ? [] : names.map(id => id.text)) }
                let key = node.key ? this.getter(scope, node.key) : "null"
                let make = this.make(node.children, scope)
                // A handler in an item that uses it: the list keeps each
                // item on its element, for the handler to find.
                f.entries.push(`[${p.at}, each(${this.getter(f.scope, node.list)}, ${key}, ${make}${scope.items ? ", true" : ""})]`)
                html += p.html
            }
        }
        return html
    }

    html(f, node, isRoot, path) {
        let ref = node.attrs.find(a => a.kind === "ref")
        if (ref && f.scope) this.fail(node.node, f.scope.content ? "a ref can't go in a component's content" : "a ref can't go in a block")
        let soleText = node.children.length === 1 && node.children[0].type === "expr"
        let dynamic = soleText || node.attrs.some(a => a.kind === "dynamic")
        // In a component's content, an element with a handler names the
        // component it belongs to, which isn't the one it's in.
        let owned = f.scope?.content && node.attrs.some(a => a.kind === "event")
        // Named by its `x` only where it has no path.
        let x = null
        let at = isRoot ? `""` : path ? `[${path}]` : null
        if (!at && (ref || dynamic || owned)) {
            // Named by its ref, else its name attribute, else a number.
            let named = node.attrs.find(a => a.kind === "static" && a.name === "name")?.value
            x = ref ? ref.name
                : named && identifier.test(named) && !f.named.has(named) ? named
                : this.next("e")
            f.named.add(x)
            at = `"${x}"`
        }
        if (ref && !isRoot && !x) this.use("follow")
        if (ref) f.refs.push(`${ref.field} = ${isRoot ? "$root" : x ? `$x.${x}` : `follow($root, ${at})`}`)
        if (owned) f.once.push(`[${at}, "owner"]`)

        // `innerHTML` replaces whatever is between the tags, and with it the
        // nodes a binding would find there by its path.
        let html = node.attrs.find(a => a.name === "innerHTML")
        if (html && node.children.some(c => c.value !== lineBreak)) this.fail(node.node, "an element with innerHTML has nothing else between its tags")
        let attrs = []
        if (x) attrs.push(`x="${x}"`)
        for (let a of node.attrs) {
            if (a === html && a.kind === "static") continue
            if (a.kind === "static") attrs.push(a.value === true ? a.name : `${a.name}="${a.value.replace(/"/g, "&quot;")}"`)
            else if (a.kind === "dynamic") this.bind(f, at, a.name, a.expr)
            else if (a.kind === "event") attrs.push(`_${a.name}="${this.handler(f, a)}"`)
        }
        let inner = ""
        if (soleText) {
            this.bind(f, at, "text", node.children[0].expr)
            // A space, so that the first write sets a text node's data
            // rather than making one.
            if (!unsafeParents.has(node.tag)) inner = " "
        } else if (html?.kind === "static") {
            // Written as it is into the template.
            inner = html.value === true ? "" : html.value
        } else inner = this.nodes(f, node.children, unsafeParents.has(node.tag) ? null : path)
        if (isRoot && !f.scope) attrs.unshift("data-root")
        let open = `<${node.tag}${attrs.map(a => " " + a).join("")}>`
        return voidTags.has(node.tag) ? open : `${open}${inner}</${node.tag}>`
    }

    // The name in the component's table of this handler: a lifted
    // function's, or one the compiler lifts for the code written in place.
    handler(f, a) {
        this.events.add(a.name)
        let e = unparen(a.expr)
        let fn = ts.isIdentifier(e) && this.cx.fns.get(this.resolve(e))
        if (fn) {
            if (!this.cx.on.includes(fn.as)) this.cx.on.push(fn.as)
            return fn.as
        }
        // The item and index themselves, not a name of the handler's own
        // that looks the same (`players.filter(player => ...)`).
        let symbols = f.scope?.symbols
        let uses = false
        if (symbols) this.names(a.expr, id => uses ||= symbols.has(this.resolve(id)))
        let name = this.fresh(this.callee(e) ?? a.name)
        if (uses) {
            // Lifted out once for every item: it finds its item, and index,
            // from the element, where the list keeps them.
            f.scope.items = true
            this.use("itemOf")
            if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) noArguments(this, e)
            let code = dedent(this.code(e), indentOf(this.sf.text, e.getStart(this.sf)))
            this.cx.lifted.push(`function ${name}($, $e, $el) {\n    let [${f.scope.params}] = itemOf($el)\n    return (${code})($e, $el)\n}`)
        } else this.cx.lifted.push(this.callable(name, a.expr))
        this.cx.on.push(name)
        return name
    }

    // A handler written in place that only calls one of the component's
    // functions (`() => remove(item)`) is named for it (`remove$0`), so
    // that it reads as what it does: in the markup, and to whatever reports
    // which handler ran.
    callee(e) {
        if (!ts.isArrowFunction(e) && !ts.isFunctionExpression(e)) return
        let body = e.body
        if (ts.isBlock(body)) {
            let only = body.statements.length === 1 && body.statements[0]
            body = only && (ts.isReturnStatement(only) || ts.isExpressionStatement(only)) && only.expression
        }
        body = body && unparen(body)
        if (body && ts.isAwaitExpression(body)) body = unparen(body.expression)
        if (!body || !ts.isCallExpression(body) || !ts.isIdentifier(body.expression)) return
        let fn = this.cx.fns.get(this.resolve(body.expression))
        return fn && `${fn.as}$`
    }

    // A block's content: a function that makes a component, or a template
    // and its spec.
    make(nodes, scope) {
        if (!nodes) return "undefined"
        if (nodes.length === 1 && nodes[0].type === "element" && nodes[0].component) {
            return `${arrow(scope)} => ${this.call(nodes[0], scope)}`
        }
        let f = this.fragment(nodes, scope ?? { params: "" })
        return `{ t: $t${f.t}, b: ${f.b}${f.once ? `, o: ${f.once}` : ""} }`
    }

    // A child component, with the props from its attributes. After an
    // `onSomething` prop runs, this component updates.
    //
    // The markup between its tags is its `children` prop: made by this
    // component, with its bindings and handlers, and updated with it
    // (`withContent`).
    call(node, scope) {
        let props = []
        for (let a of node.attrs) {
            if (a.kind === "static") props.push(`${key(a.name)}: ${JSON.stringify(a.value)}`)
            else if (/^on[A-Z]/.test(a.name)) {
                this.use("after")
                props.push(`${key(a.name)}: after(${this.code(a.expr)}, $)`)
            } else {
                let code = this.code(a.expr)
                props.push(a.name === code ? a.name : `${key(a.name)}: ${code}`)
            }
        }
        if (!hasContent(node)) return `${node.tag}(${props.length ? `{ ${props.join(", ")} }` : "{}"})`
        if (scope?.params || scope?.content) this.fail(node.node, `<${node.tag}> with content can't go in a list item or in other content`)
        let c = this.fragment(node.children, { params: "", content: true }, true)
        this.use("withContent")
        props.push("children: $children")
        return `withContent($, { t: $t${c.t}, b: ${c.b}${c.once ? `, o: ${c.once}` : ""} }, $children => ${node.tag}({ ${props.join(", ")} }))`
    }
}

// `const name = (...) => ...` or `const name = function (...) { ... }`: a
// function, lifted out like a function declaration.
function liftable(s) {
    if (!ts.isVariableStatement(s) || !(s.declarationList.flags & ts.NodeFlags.Const)) return
    let [d, more] = s.declarationList.declarations
    if (more || !ts.isIdentifier(d.name) || !d.initializer) return
    let init = unparen(d.initializer)
    return ts.isArrowFunction(init) || ts.isFunctionExpression(init) ? init : undefined
}

// `arguments` in a lifted function would have the context first, and in an
// arrow function it was the component's.
function noArguments(m, fn) {
    let visit = n => {
        if (ts.isIdentifier(n) && n.text === "arguments") m.fail(n, "a function that's lifted out with the context can't use arguments")
        if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isClassLike(n)) return
        ts.forEachChild(n, visit)
    }
    ts.forEachChild(fn, visit)
}

// Whether a function passed on as a value can be written as an arrow
// function as it is, without parentheses.
function bare(id) {
    let p = id.parent
    return (ts.isCallExpression(p) || ts.isNewExpression(p)) && p.expression !== id
        || ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isVariableDeclaration(p)
        || ts.isArrayLiteralExpression(p) || ts.isReturnStatement(p) || ts.isJsxExpression(p)
}

// A lifted getter's parameters: `$`, and in a list `($, item, index)`.
function arrow(scope) {
    return scope?.params ? `($, ${scope.params})` : "$"
}

// Whether a component has markup between its tags.
function hasContent(node) {
    return node.children.some(x => x.value !== lineBreak)
}

// Takes `indent` off the start of each line after the first.
function dedent(text, indent) {
    return text.split("\n").map((line, i) => i && line.startsWith(indent) ? line.slice(indent.length) : line).join("\n")
}

// The names a declaration's name declares: `a`, or those in `{ a, b: [c] }`.
function bindingNames(name) {
    if (ts.isIdentifier(name)) return [name]
    return name.elements.flatMap(el => ts.isOmittedExpression(el) ? [] : bindingNames(el.name))
}

// Types, which say nothing about what a name holds.
function skipped(node) {
    return ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)
}

// A name that's a property's, not a variable's: `a.name`, `{ name: 1 }`, `<x name="">`.
function isPropertyName(id) {
    let p = id.parent
    if (!p) return false
    if (ts.isPropertyAccessExpression(p)) return p.name === id
    // `import { name as local }`: the module's name for it, not this one's.
    if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return p.propertyName === id
    if (ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)
        || ts.isGetAccessor(p) || ts.isSetAccessor(p) || ts.isBindingElement(p)) return p.propertyName === id || (!ts.isBindingElement(p) && p.name === id)
    return ts.isJsxAttribute(p) || ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxClosingElement(p)
        || ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p) || ts.isQualifiedName(p)
}

function isJsx(node) {
    return ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)
}

function unparen(node) {
    while (ts.isParenthesizedExpression(node)) node = node.expression
    return node
}

// JSX's rule for text: lines are trimmed and joined with a space, and
// whitespace that holds a line break goes.
function cleanText(text) {
    let lines = text.split(/\r\n|\n|\r/)
    let lastFull = Math.max(0, lines.findLastIndex(line => /[^ \t]/.test(line)))
    let out = ""
    lines.forEach((line, i) => {
        let t = line.replace(/\t/g, " ")
        if (i > 0) t = t.replace(/^ +/, "")
        if (i < lines.length - 1) t = t.replace(/ +$/, "")
        if (!t) return
        out += i === lastFull ? t : t + " "
    })
    return out
}

function indentOf(text, pos) {
    let start = text.lastIndexOf("\n", pos - 1) + 1
    return text.slice(start, pos).match(/^\s*/)[0]
}

// The `i`th short name: a...z, A...Z, aa, ab...
function shortName(i) {
    const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    let name = ""
    for (i++; i > 0; i = Math.floor((i - 1) / letters.length)) name = letters[(i - 1) % letters.length] + name
    return name
}

function objectLiteral(entries) {
    let one = `{ ${entries.join(", ")} }`
    if (one.length <= 80 && !one.includes("\n")) return one
    return `{\n${entries.map(e => "    " + e.replace(/\n/g, "\n    ") + ",").join("\n")}\n}`
}

function key(name) {
    return identifier.test(name) ? name : JSON.stringify(name)
}
