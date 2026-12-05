// Compiles the class components in a .tsx file into code written the way the
// _action timer is by hand: the markup becomes a <template>, the elements the
// code touches get an `x` attribute that getXElements collects, and event
// handlers become `_click="name"` attributes that call the component's methods.
// What the markup shows becomes a spec, made once when the module loads, of
// functions the component calls with itself as `this`: an instance holds only
// its fields and the elements it changes, with no closures of its own.
//
//   export default class Timer extends Component<{ id: number }> {
//       state = "stopped" as TimerState
//       clock!: HTMLButtonElement
//       toggle() { ... }
//       render() {
//           return <article>
//               <button ref={this.clock} onclick={this.toggle}>{this.label()}</button>
//               {this.open && <Settings onClose={() => this.open = false} />}
//               {this.items.map(item => <li key={item.id}>{item.name}</li>)}
//           </article>
//       }
//   }
//
// - `name={expr}` sets an attribute or property, `{expr}` text.
// - `onclick={this.method}` (lowercase) is a DOM event: `method(event, element)`.
//   Other handler code becomes a method the compiler adds to the class.
// - `ref={this.field}` puts the element in the field.
// - `{cond && <X/>}`, `{cond ? <X/> : <Y/>}` and `{list.map(x => <X key={...}/>)}`
//   are blocks. A block holds one element or one component. A list item can't
//   hold another list, a ref, or a handler that uses the item.
// - On a component, an `onSomething={fn}` prop updates this component after
//   `fn` runs. Props are read once, when the component is made.
// - `<Box>content</Box>`: the content is this component's markup, shown where
//   Box's render() puts `{this.props.children}` (once, outside any block). Its
//   bindings and handlers are this component's, and update with it. It can't
//   hold a ref.
// - render() only returns JSX. Its root is one element, or a <>fragment</> if
//   the component is only ever mounted (`mount(document.body, App)`).
// - Code run from the markup updates the component afterwards; anything else
//   (a timeout, a tick) calls `this.update()`.
//
// JSX anywhere else is an error, since nothing would compile it.

import ts from "typescript"

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
const identifier = /^[A-Za-z_$][\w$]*$/
// A line break in a template literal's source, after a backslash, adds nothing to the string.
const lineBreak = "\u0000"

export function compile(source, { file = "Component.tsx", runtime = "../compiler/runtime.ts" } = {}) {
    let sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    let m = new Module(sf, file)
    let edits = []
    for (let statement of sf.statements) {
        if (!ts.isClassDeclaration(statement)) continue
        let render = statement.members.find(x => ts.isMethodDeclaration(x) && x.name.getText(sf) === "render")
        let ret = render?.body?.statements.at(-1)
        if (!ret || !ts.isReturnStatement(ret) || !ret.expression || !isJsx(unparen(ret.expression))) continue
        if (render.body.statements.length > 1) {
            m.fail(render.body.statements[0], "render() only returns JSX, since what it compiles to can't see its variables")
        }
        m.component(render, ret, edits)
    }
    let visit = node => {
        if (isJsx(node) && !m.consumed.has(node)) m.fail(node, "JSX only goes in what render() returns")
        ts.forEachChild(node, visit)
    }
    visit(sf)
    if (!m.templates.length) return source

    if (m.events.size) m.use("on")
    let header = [`import { ${[...m.runtime].sort().join(", ")} } from ${JSON.stringify(runtime)}`, ""]
    if (m.events.size) header.push(`on(${[...m.events].map(e => JSON.stringify(e)).join(", ")})`, "")
    m.templates.forEach((html, i) => header.push(`let $t${i} = template(\`${html}\`)`))
    header.push("")
    m.specs.forEach(spec => header.push(`let $b${spec.n} = ${spec.code}`))
    let imports = sf.statements.filter(ts.isImportDeclaration)
    let at = imports.length ? imports.at(-1).end : 0
    edits.push([at, at, (at ? "\n\n" : "") + header.join("\n") + (at ? "" : "\n\n")])

    let out = source
    for (let [start, end, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + text + out.slice(end)
    return out
}

class Module {
    constructor(sf, file) {
        this.sf = sf
        this.file = file
        this.templates = []
        this.specs = []
        this.events = new Set()
        this.runtime = new Set(["template"])
        this.counts = {}
        this.consumed = new Set()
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

    // Rewrites a class's render() into the code that makes its element, and
    // adds the methods its inline handlers become.
    component(render, ret, edits) {
        this.methods = []
        this.slot = false
        let jsx = unparen(ret.expression)
        let nodes = ts.isJsxFragment(jsx) ? this.children(jsx) : [this.element(jsx)]
        let indent = indentOf(this.sf.text, render.getStart(this.sf))
        let inner = indent + "    "
        let f = { host: false }, lines
        if (nodes.length === 1 && nodes[0].type === "element" && nodes[0].component) {
            // A component that wraps another: its root is the other's, and
            // what it updates is the content it gave it.
            this.use("contentOf")
            lines = [`let $c = ${this.create(nodes[0], null)}`, "$c.$outer = this", "this.$bound = contentOf($c)", "return $c.render()"]
        } else {
            f = this.fragment(nodes, null)
            this.use("Bound", f.host ? "fill" : "clone")
            lines = [f.host ? `let $root = $host, $x = fill($host, $t${f.t})` : `let [$root, $x] = clone($t${f.t})`]
            lines.push(...f.refs)
            lines.push(`this.$bound = new Bound(this, $root, $x, $b${f.b})`, "$root.app = this", "this.update()", "return $root")
        }
        let body = `{\n${lines.map(l => inner + l).join("\n")}\n${indent}}`
        edits.push([render.body.getStart(this.sf), render.body.end, body])
        if (f.host) edits.push([render.parameters.pos, render.parameters.end, "$host"])
        if (this.methods.length) {
            let at = render.getStart(this.sf)
            let methods = this.methods.map(m => m.split("\n").join("\n" + indent))
            edits.push([at, at, methods.join("\n\n" + indent) + "\n\n" + indent])
        }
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
            let code = this.text(init.expression)
            if (name === "key") key = code
            else if (name === "ref") {
                if (component || !/^this\.[A-Za-z_$][\w$]*$/.test(code)) this.fail(p, "ref={this.field} goes on an element")
                attrs.push({ kind: "ref", name: code.slice(5), code })
            } else if (!component && /^on[a-z]/.test(name)) attrs.push({ kind: "event", name: name.slice(2), code, expr: init.expression })
            else attrs.push({ kind: "dynamic", name, code })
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
        if (this.text(e) === "this.props.children") return [{ type: "slot", node: e }]
        if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && isJsx(unparen(e.right))) {
            return [{ type: "if", test: this.text(e.left), yes: this.side(e.right), no: null, node: e }]
        }
        if (ts.isConditionalExpression(e) && (isJsx(unparen(e.whenTrue)) || isJsx(unparen(e.whenFalse)))) {
            let yes = this.side(e.whenTrue), no = this.side(e.whenFalse)
            let test = this.text(e.condition)
            if (!yes) return [{ type: "if", test: `!(${test})`, yes: no, no: null, node: e }]
            return [{ type: "if", test, yes, no, node: e }]
        }
        let each = this.map(e)
        if (each) return [each]
        return [{ type: "expr", code: this.text(e) }]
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
            list: this.text(e.expression.expression),
            pattern: this.text(pattern.name),
            index: index ? this.text(index.name) : null,
            key: item.key,
            children: [item],
            node: e,
        }
    }

    // --- Nodes into specs ---

    // A function the component calls with itself as `this`, and in a list,
    // with the item and its index.
    getter(scope, code) {
        return `function (${scope?.params ?? ""}) { return ${code} }`
    }

    // A template and its spec: the component's own, a block's (in `scope`,
    // which names a list's item and index), or the content of a component's
    // tags (`many`, which can be any number of nodes).
    fragment(nodes, scope, many = false) {
        let single = !many && nodes.length === 1 && nodes[0].type === "element" && !nodes[0].component
        if (scope && !single && !many) this.fail(nodes[0]?.node ?? this.sf, "a block holds one element or one component")
        let f = { refs: [], entries: [], scope, host: !single, named: new Set() }
        // Its template comes before those of the blocks in it.
        f.t = this.templates.push("") - 1
        let html = single ? this.html(f, nodes[0], true) : this.nodes(f, nodes)
        this.templates[f.t] = html.replace(/[\\`]|\$\{/g, m => "\\" + m).replaceAll(lineBreak, "\\\n")
        // Its spec comes after those of the blocks in it, which it names.
        f.b = this.specs.length
        let code = f.entries.length ? `[\n${f.entries.map(e => "    " + e.replace(/\n/g, "\n    ") + ",").join("\n")}\n]` : "[]"
        this.specs.push({ n: f.b, code })
        return f
    }

    nodes(f, nodes) {
        let html = ""
        for (let node of nodes) {
            if (node.type === "text") html += node.value
            else if (node.type === "expr") {
                let x = this.next("t")
                f.entries.push(`["${x}", "data", ${this.getter(f.scope, node.code)}]`)
                html += `<template x="${x}"></template>`
            } else if (node.type === "slot") {
                if (f.scope) this.fail(node.node, "{this.props.children} can't go in a block or in content")
                if (this.slot) this.fail(node.node, "{this.props.children} goes in once")
                this.slot = true
                let x = this.next("s")
                f.entries.push(`["${x}", "slot", ${this.getter(null, "this.props.children")}]`)
                html += `<template x="${x}"></template>`
            } else if (node.type === "element" && node.component) {
                let x = this.next("c")
                f.entries.push(`["${x}", "child", ${this.make([node], f.scope)}]`)
                html += `<template x="${x}"></template>`
            } else if (node.type === "element") {
                html += this.html(f, node, false)
            } else if (node.type === "if") {
                let x = this.next("b")
                this.use("when")
                let args = [this.getter(f.scope, node.test), this.make(node.yes, f.scope)]
                if (node.no) args.push(this.make(node.no, f.scope))
                f.entries.push(`["${x}", when(${args.join(", ")})]`)
                html += `<template x="${x}"></template>`
            } else if (node.type === "each") {
                if (f.scope?.each) this.fail(node.node, "a list item can't hold another list")
                let x = this.next("b")
                this.use("each")
                let params = node.index ? `${node.pattern}, ${node.index}` : node.pattern
                let scope = { params, each: true, content: f.scope?.content, names: new Set(params.match(/[A-Za-z_$][\w$]*/g)) }
                let key = node.key ? this.getter(scope, node.key) : "null"
                f.entries.push(`["${x}", each(${this.getter(f.scope, node.list)}, ${key}, ${this.make(node.children, scope)})]`)
                html += `<template x="${x}"></template>`
            }
        }
        return html
    }

    html(f, node, isRoot) {
        let ref = node.attrs.find(a => a.kind === "ref")
        if (ref && f.scope) this.fail(node.node, f.scope.content ? "a ref can't go in a component's content" : "a ref can't go in a block")
        let soleText = node.children.length === 1 && node.children[0].type === "expr"
        let dynamic = soleText || node.attrs.some(a => a.kind === "dynamic")
        // In a component's content, an element with a handler names the
        // component it belongs to, which isn't the one it's in.
        let owned = f.scope?.content && node.attrs.some(a => a.kind === "event")
        let x = isRoot ? "" : null
        if (!isRoot && (ref || dynamic || owned)) {
            // Named by its ref, else its name attribute, else a number.
            let named = node.attrs.find(a => a.kind === "static" && a.name === "name")?.value
            x = ref ? ref.name
                : named && identifier.test(named) && !f.named.has(named) ? named
                : this.next("e")
            f.named.add(x)
        }
        if (ref) f.refs.push(`${ref.code} = ${isRoot ? "$root" : `$x.${x}`}`)
        if (owned) f.entries.push(`["${x}", "owner"]`)

        let attrs = []
        if (x) attrs.push(`x="${x}"`)
        for (let a of node.attrs) {
            if (a.kind === "static") attrs.push(a.value === true ? a.name : `${a.name}="${a.value.replace(/"/g, "&quot;")}"`)
            else if (a.kind === "dynamic") f.entries.push(`["${x}", ${JSON.stringify(a.name)}, ${this.getter(f.scope, a.code)}]`)
            else if (a.kind === "event") attrs.push(`_${a.name}="${this.handler(f, a)}"`)
        }
        let inner = ""
        if (soleText) f.entries.push(`["${x}", "text", ${this.getter(f.scope, node.children[0].code)}]`)
        else inner = this.nodes(f, node.children)
        if (isRoot && !f.scope) attrs.unshift("data-root")
        let open = `<${node.tag}${attrs.map(a => " " + a).join("")}>`
        return voidTags.has(node.tag) ? open : `${open}${inner}</${node.tag}>`
    }

    // The name of the component's method for this handler: `this.method`'s
    // own, or one the compiler adds to the class.
    handler(f, a) {
        this.events.add(a.name)
        let own = /^this\.([A-Za-z_$][\w$]*)$/.exec(a.code)
        if (own) return own[1]
        for (let name of f.scope?.names ?? []) {
            if (new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(a.code)) {
                this.fail(a.expr, `a handler in a list item can't use ${name}: it's a method, made once for every item`)
            }
        }
        let name = this.next(a.name)
        let e = a.expr
        if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) {
            let async = e.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) ? "async " : ""
            let params = e.parameters.map(p => this.text(p)).join(", ")
            let body = ts.isBlock(e.body) ? this.text(e.body) : `{\n    ${this.text(e.body)}\n}`
            this.methods.push(`${async}${name}(${params}) ${body}`)
        } else {
            this.methods.push(`${name}(event: Event, element: Element) {\n    return (${a.code})(event, element)\n}`)
        }
        return name
    }

    // A block's content: a function that makes a component (called with the
    // component as `this`), or a template and its spec.
    make(nodes, scope) {
        if (!nodes) return "undefined"
        if (nodes.length === 1 && nodes[0].type === "element" && nodes[0].component) {
            return `function (${scope?.params ?? ""}) { return ${this.create(nodes[0], scope)} }`
        }
        let f = this.fragment(nodes, scope ?? { params: "", names: new Set() })
        return `{ t: $t${f.t}, b: $b${f.b} }`
    }

    // `new Component({ ...props })`, its content among them.
    create(node, scope) {
        let props = []
        for (let a of node.attrs) {
            if (a.kind === "static") props.push(`${key(a.name)}: ${JSON.stringify(a.value)}`)
            else if (/^on[A-Z]/.test(a.name)) {
                this.use("after")
                props.push(`${key(a.name)}: after(${a.code}, this)`)
            } else props.push(a.name === a.code ? a.name : `${key(a.name)}: ${a.code}`)
        }
        if (node.children.some(x => x.value !== lineBreak)) {
            let c = this.fragment(node.children, { params: scope?.params ?? "", names: scope?.names ?? new Set(), each: scope?.each, content: true }, true)
            this.use("Content")
            props.push(`children: new Content(this, $t${c.t}, $b${c.b}${scope?.params ? `, ${scope.params}` : ""})`)
        }
        return `new ${node.tag}(${props.length ? `{ ${props.join(", ")} }` : "{}"})`
    }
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

function key(name) {
    return identifier.test(name) ? name : JSON.stringify(name)
}
