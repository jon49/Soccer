# compiler

The `.tsx` closure-component compiler from
[`../timer/src/tsx-closure`](https://github.com/jon49/timer/tree/master/src/tsx-closure/compiler)
(copied at timer commit `57428e6`). Its README there explains what a
component is and what each piece of markup compiles to: a component is a
function whose last statement returns JSX, and the compiler lifts its inner
functions, and the code in its markup, out to module level as
`function name($) { return (...args) => ... }`, given the instance's context
`$` (one plain object holding the variables they read) when they run.

- `compile.js`: reads a `.tsx` file with TypeScript's parser, asks its
  checker what each name refers to, and rewrites each component.
- `vite-plugin.js`: runs it before Vite's own TSX transform. Unchanged.
  `vite.config.ts` points it at the runtime, `src/web/app/runtime.ts`.
- `print.js`: `node compiler/print.js src/web/pages/teams.page.tsx` prints
  what a file compiles to. Unchanged.
- `jsx.d.ts`: the types the markup is checked against.

What soccer changed (why, and what it found, in [`CHANGES.md`](CHANGES.md)):

- `compile.js`: the markup between a component's tags (`<Help>...</Help>`),
  as tsx-class has it (timer `929b332`): it's made by the component that
  wrote it, with that component's bindings and handlers
  (`withContent($, spec, children => Help({ children }))`), and shown where
  the child puts `{props.children}` (a "slot", written once). An element in
  it with a handler is that writer's ("owner"). Also, the name in
  `import { name as local }` doesn't count as one of the module's, so a
  component's function can still be called `name`.
- `jsx.d.ts`: `children`, and `key` on elements (TypeScript doesn't apply
  `IntrinsicAttributes` to them), `class={... : null}`, and the attributes
  soccer uses that have no DOM property of that name: `popovertarget`,
  `popovertargetaction`, `maxlength`, `readonly`, `innerHTML`.
- The runtime (`src/web/app/runtime.ts`): handlers may be async and run one at
  a time, in order; a component updates once its handler finishes; what a
  handler returns or rejects with is toasted; each finished handler fires
  `app:done` (with the name a renamed function had in the source); a submit
  or a link with a handler doesn't navigate; `run()` runs a handler from code;
  `make()` makes a component from code; `enqueue()` and `destroy()` for the
  router; `$mount` runs once per instance; an `innerHTML` binding; `value=`
  and `checked=` set the default (the attribute) too; and a callback prop
  that returns a promise updates its parent once the promise settles.
