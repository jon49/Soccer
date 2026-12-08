// From ../timer/src/html-tag-timer/compiler (timer 4e17181).
//
// Takes the whitespace out from between the tags of every html`...` template,
// at build time, so that setting `innerHTML`/`outerHTML` doesn't make a text
// node for each indent. It changes the source the way JSX treats whitespace:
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
import ts from "typescript";

const isSpace = (c) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";

// `parts` are the raw literal parts of one template, in order, with the `${}`s
// between them. Returns them compacted.
export function compactParts(parts) {
  let state = "text",
    quote = "";
  return parts.map((s) => {
    let out = "";
    for (let i = 0; i < s.length; ) {
      let c = s[i];
      if (state === "quote") {
        if (c === quote) state = "tag";
        out += c;
        i++;
        continue;
      }
      // A backslash before a line break continues the line; leave it be.
      if (isSpace(c) && s[i - 1] !== "\\") {
        let j = i;
        while (j < s.length && isSpace(s[j])) j++;
        let ws = s.slice(i, j);
        if (state === "tag") {
          if (s[j] !== ">") out += " ";
        } else if (!ws.includes("\n")) {
          out += ws;
        } else {
          // The start of a part is the template's start or a `${}`'s
          // end; the end of one (or its `$` of `$${}`) a `${}`'s start.
          let afterBoundary = i === 0 || s[i - 1] === ">";
          let beforeBoundary =
            j === s.length || s[j] === "<" || (s[j] === "$" && j === s.length - 1);
          if (!(afterBoundary && beforeBoundary)) out += " ";
        }
        i = j;
        continue;
      }
      if (state === "text" && c === "<" && /[A-Za-z/!]/.test(s[i + 1] ?? "")) state = "tag";
      else if (state === "tag" && (c === '"' || c === "'")) {
        state = "quote";
        quote = c;
      } else if (state === "tag" && c === ">") state = "text";
      out += c;
      i++;
    }
    return out;
  });
}

// Rewrites the html`...` templates in a module's source. Returns null if there
// are none.
export function compactHtml(code, file = "file.ts", tag = "html") {
  if (!code.includes(`${tag}\``)) return null;
  let sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let edits = [];
  let visit = (node) => {
    if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === tag) {
      let t = node.template;
      // [start, end) of each literal part, inside its `, ${ and }.
      let ranges = ts.isNoSubstitutionTemplateLiteral(t)
        ? [[t.getStart(sf) + 1, t.end - 1]]
        : [
            [t.head.getStart(sf) + 1, t.head.end - 2],
            ...t.templateSpans.map(({ literal: l }) => [
              l.getStart(sf) + 1,
              l.end - (ts.isTemplateTail(l) ? 1 : 2),
            ]),
          ];
      let parts = compactParts(ranges.map(([a, b]) => code.slice(a, b)));
      ranges.forEach(([a, b], i) => edits.push([a, b, parts[i]]));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) return null;
  edits.sort((x, y) => y[0] - x[0]);
  for (let [a, b, text] of edits) code = code.slice(0, a) + text + code.slice(b);
  return code;
}

// The Vite plugin. It runs before the types are stripped, on the app's own
// modules: those under `root` (the linked packages, ../jon49-web and the
// rest, aren't under node_modules once Vite resolves them).
export default function compactHtmlPlugin({ root = "" } = {}) {
  return {
    name: "compact-html",
    enforce: "pre",
    transform(code, id) {
      let file = id.split("?")[0];
      if (!file.startsWith(root) || file.includes("/node_modules/")) return;
      if (!/\.[cm]?[jt]sx?$/.test(file)) return;
      let out = compactHtml(code, id);
      // The line numbers move, so there's no source map for it.
      return out == null ? undefined : { code: out, map: { mappings: "" } };
    },
  };
}
