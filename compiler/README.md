# compiler

The `.tsx` class-component compiler from
[`../timer/src/tsx-class`](https://github.com/jon49/timer/tree/master/src/tsx-class/compiler)
(copied at timer commit `0306210`). Its README there explains what a component
is and what each piece of markup compiles to.

- `compile.js`: reads a `.tsx` file with TypeScript's parser and rewrites each
  class component's `render()` into a `<template>` and a spec of bindings.
  Unchanged from timer.
- `vite-plugin.js`: runs it before Vite's own TSX transform. Unchanged.
  `vite.config.ts` points it at the runtime, `src/web/app/runtime.ts`.
- `print.js`: `node compiler/print.js src/web/pages/teams.page.tsx` prints
  what a file compiles to. Unchanged.
- `jsx.d.ts`: the types the markup is checked against.

What soccer changed:

- `jsx.d.ts`: `key` on elements (TypeScript doesn't apply
  `IntrinsicAttributes` to them), `class={... : null}`, and the attributes
  soccer uses that have no DOM property of that name: `popovertarget`,
  `popovertargetaction`, `maxlength`, `readonly`, `innerHTML`.
- The runtime (`src/web/app/runtime.ts`): handlers may be async and run one at
  a time, in order; a component updates once its handler finishes; what a
  handler returns or rejects with is toasted; each finished handler fires
  `app:done`; a submit or a link with a handler doesn't navigate; `run()` runs
  a handler from code; `enqueue()` and `destroy()` for the router; an
  `innerHTML` binding; `value=` and `checked=` set the default (the
  attribute) too; and a callback prop that returns a promise updates its
  parent once the promise settles.
