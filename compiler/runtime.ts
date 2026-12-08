// What the compiled templates call in the browser, and the `html` tag they're
// written with, which the compiler (compile.js) replaces wherever it's used.

/** A template of HTML: `${x}` is escaped, `$${x}` goes in as it is, and an
 * array is joined. Compiled away, so it never runs. */
export function html(_literals: TemplateStringsArray, ..._values: unknown[]): string {
    throw new Error("html`...` should have been compiled away")
}

let entities: Record<string, string> = { "&": "&amp;", ">": "&gt;", "<": "&lt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }

/** `x` as text in HTML, as html-template-tag escapes it (undefined is ""). */
export function esc(x: unknown) {
    return x === undefined ? "" : String(x).replace(/[&><"'`]/g, c => entities[c])
}

/** A value the compiler couldn't tell is an array or not: joined if it is. */
export function value(x: unknown) {
    return Array.isArray(x) ? x.join("") : esc(x)
}
