# compiler

The `.tsx` function-component compiler from
[`../timer/src/tsx-context`](https://github.com/jon49/timer/tree/master/src/tsx-context/compiler)
(copied at timer commit `87aa544`). Its README there explains what a
component is and what each piece of markup compiles to: a component is a
function whose last statement returns JSX, and the compiler lifts its inner
functions, and the code in its markup, out to module level as plain
functions that take the instance's context first, `function name($,
...args)`. The context is one plain object holding the variables they read,
as fields named `a`, `b`, ... (a minifier keeps property names); in the
development mode (`npm start`, the e2e tests) and with `node compiler/print.js
--debug`, the fields keep their variables' names.
A binding names its node by its path from the template's root (`[3,0]`),
which the update follows when the value changes, so an instance keeps only
its root; only a node whose place can't be counted gets an `x` attribute. A
run of text and values is one text node in the template, written whole, and
a block's anchor is a comment there. A list updates in place the items whose
key is where it was, and moves only those out of order.

- `compile.js`: reads a `.tsx` file with TypeScript's parser, asks its
  checker what each name refers to, and rewrites each component. Unchanged:
  timer took soccer's changes (`~/r/compiler-context.txt`): a handler in a
  list item may use the item (lifted once, it finds the item with the
  runtime's `itemOf`), decided by the item's symbol, not its name; a
  handler written as one call is named for the function it calls;
  `innerHTML` can't go with children, and a static one is written into the
  template.
- `vite-plugin.js`: runs it before Vite's own TSX transform. Unchanged.
  `vite.config.ts` points it at the runtime, `src/web/app/runtime.ts`.
- `print.js`: `node compiler/print.js src/web/pages/teams.page.tsx` prints
  what a file compiles to. Unchanged.
- `jsx.d.ts`: the types the markup is checked against. Unchanged.

Soccer's earlier copy, of timer's tsx-closure, gained content between a
component's tags, the `import { a as b }` fix and the `jsx.d.ts` additions;
timer took them into tsx-context. [`CHANGES.md`](CHANGES.md) says what they
were and why.

What soccer's runtime (`src/web/app/runtime.ts`) changes from timer's:
handlers may be async and run one at a time, in order; a component updates
once its handler finishes; what a handler returns or rejects with is toasted;
each finished handler fires `app:done` (with the name a renamed function had
in the source); a submit or a link with a handler doesn't navigate; `run($,
name, fn, ...args)` runs a handler from code; `make()` makes a component from
code; `enqueue()` and `destroy()` for the router;
`value=` and `checked=` set the default (the attribute) too; and a callback
prop that returns a promise updates its parent once the promise settles.
