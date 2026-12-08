# Soccer's changes to the tsx-closure compiler

> Timer took these changes into tsx-context (timer `424eb2c`), the compiler
> soccer now uses, which also gives lifted functions the context as their
> first argument in place of returning a closure. This note stays as the
> record of what soccer changed and why.

What soccer changed in the compiler from `../timer/src/tsx-closure/compiler`
(timer commit `57428e6`), and why, for whoever keeps the timer's copy. Soccer
converted its pages from tsx-class components (branch `tsx-class`) to
tsx-closure function components (branch `tsx-closure`, 2026-12-05). The pages
needed three things the timer's compiler doesn't have, and the conversion
turned up one bug.

`diff ../timer/src/tsx-closure/compiler/compile.js compiler/compile.js` shows
all of `compile.js`'s changes (about 40 lines).

## 1. Content between a component's tags (`<Help>...</Help>`)

**Why.** Every soccer page has a "How this page works" popover. It's one
wrapper with different markup in it on each page, and that markup has the
page's own bindings and blocks in it (`{!props.loggedIn && <LoginTip />}`,
`{m.creditScorer ? ... : ...}`). Without content, the wrapper would be copied
eight times. tsx-class got content in timer `929b332`; tsx-closure was written
after that but without it, and failed on any component with content (`<X>
can't hold content`).

**What it means.** The same as in tsx-class. The content belongs to the
component that wrote it: it's made from that component's context, with that
component's bindings and handlers, and it updates when that component does.
The child decides only *where* the content goes, by putting `{props.children}`
in its markup:

```tsx
export function Help(props: { title?: string; children?: JSX.Children }) {
  return (
    <div id="pageHelp" class="help-popover" popover="">
      <h2>{props.title ?? "How this page works"}</h2>
      <div class="help-body">{props.children}</div>
    </div>
  );
}

// In a page:
{total > 0 && (
  <Help>
    <p>Each team keeps its own players...</p>
    {!props.loggedIn && <LoginTip />}
  </Help>
)}
```

**What it compiles to.**

- The writer: a component with content becomes

  ```ts
  ["b0", when($ => $.total > 0,
      $ => withContent($, { t: $t2, b: $b1 }, $children => Help({ children: $children })))]
  ```

  `{ t, b, o }` is the content's own template and specs, compiled like a
  block's but allowed any number of top-level nodes (`fragment(nodes, scope,
  many = true)`), with scope `{ content: true }`. Its getters take the
  *writer's* `$`.
- The child: `{props.children}` (or a `children` destructured from the props)
  becomes a "slot" entry, `["s0", "slot", $ => $.props.children]`. It goes in
  the `once` spec, since props are read once: the compiler fails if the props
  are ever reassigned. `once()` swaps the placeholder for the content's nodes.
- An element in the content with a handler gets `["e3", "owner"]`, also in the
  `once` spec, which sets `el.owner = $` (the writer). `dispatch` looks at
  `el.owner` before walking up the `[data-root]`s. Without it, a handler in
  the content would be looked up on the child first, and found there if the
  child has a function with the same name.

**How the writer keeps the content up to date.** This is where it differs from
tsx-class. There, the writer's Bound found the content through the child
instance (`contentOf(child)`, which reads `child.props.children`). A closure
component's function returns only its root element; nothing outside it can
reach its props. So the writer makes the content itself, and `withContent`
returns both:

```ts
export function withContent($, spec, make: (children: Content) => Element): Made {
  let content = new Content($, spec);
  return { root: make(content), bound: content };
}
```

So a component's make function, in a "child" entry or a block, may now return
either an Element (as before) or `{ root, bound }`. `Bound` (for "child"
entries) and `build()` (for `when` and `each`) accept both, and keep the
`bound` to update with the writer. The `$children => Help(...)` arrow is made
only while the component is being made, and isn't kept.

**Limits.** These give compile errors:
- `{props.children}` inside a block, or used twice.
- A `ref` in content.
- A component with content in a list item, or inside other content. These
  would need the item's parameters passed through `withContent`, and soccer
  doesn't need them.

Runtime pieces: `Content`, `withContent`, the "slot" and "owner" cases in
`once()`, `made_()` in `Bound` and `build()`, and `el.owner` in `dispatch`.
`jsx.d.ts` gets `ElementChildrenAttribute { children }`, `type Children =
unknown`, and `children?: unknown` on elements, so TypeScript checks content
as the `children` prop.

## 2. Bug: `import { a as b }` took the name `a`

**What happened.** The play view has a handler `swapAll` and imports a
different `swapAll` from `player-swap.js`. In the function version, the
handler's body calling the import would call the handler itself instead, so
the import was renamed: `import { swapAll as swapPlayers }`. The handler was
still lifted out as `swapAll$1`, and the button rendered `_click="swapAll$1"`.

**Why.** `moduleNames()` counts every identifier the checker can't resolve as
taken (a global). The checker runs with `noResolve`, so it can't resolve the
`swapAll` in `import { swapAll as swapPlayers }`, and `isPropertyName()` didn't
treat that position as a property name. So `swapAll` counted as taken.

**Fix** (in `isPropertyName`):

```js
// `import { name as local }`: the module's name for it, not this one's.
if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return p.propertyName === id
```

This applies to the timer's copy as is. Handler names matter beyond looks:
they're the `_click` names, and soccer's e2e tests wait for `app:done` by
handler name. To be safe either way, soccer's runtime also strips a `$N`
suffix from the name it reports.

## 3. Types (`jsx.d.ts`)

Besides the content types above:
- `key` on elements. TypeScript doesn't apply `IntrinsicAttributes` to
  intrinsic elements, so `<li key=...>` was an error.
- `class?: string | null`, so `class={cond ? "x" : null}` removes the
  attribute.
- Attributes soccer uses that have no DOM property of that name:
  `popovertarget`, `popovertargetaction`, `maxlength`, `readonly`, and
  `innerHTML` (set as HTML; for the formation's SVG).

These are the same as soccer's tsx-class `jsx.d.ts`.

## 4. The runtime (`src/web/app/runtime.ts`)

Most of the runtime changes are soccer's own, the same ones its tsx-class
runtime has, and wouldn't belong in the timer:
- Async handlers queue and run one at a time.
- Toasts for what a handler returns or rejects with.
- `app:done` after each handler.
- A submit, or a link with a handler, doesn't navigate.
- `keepInPlace` after a submit.
- `value=` and `checked=` set the default (the attribute) too.
- `innerHTML`.

Three changes are specific to the closure runtime:

- **`$mount` runs once per instance.** The runtime now keeps a
  `WeakSet<Context>` of instances already mounted. Without it, a component in
  a block on a fragment page mounted twice. `fill($host, ...)` puts the
  content into a host that is already in the page, so the first `update()`
  finds each block's anchor connected and calls `mounted()` on what it
  creates. Then the caller (soccer's router, or the timer's `mount()`) calls
  `mounted(host)` again, which reaches the same components. **The timer
  probably has this too:** `mount(document.body, App)` with a fragment `App`,
  and a component with `onMount` inside one of its blocks or lists, would run
  `onMount` twice. tsx-class avoided it by setting `$mount = null` on the
  instance; a closure component's `$on` table is shared by every instance, so
  the runtime has to remember instead.
- **`run($, name, fn, ...args)` takes the function, not just the name.** Only
  the functions the markup uses as handlers are in `$on`. Code that decides
  what a tap does (`match-select.js`) runs other functions too
  (`updateUserPosition`, `removePoint`, ...). So the play view hands
  `match-select.js` an object of its functions, and `run()` takes the
  function along with the name it reports.
- **`make(Component, props, host?)`** calls a component from code, typed: a
  component's source signature has a second parameter (its `Life`) that the
  compiled function doesn't. `mount()` uses it.

## 5. Observations, not changed

- **A function the markup calls allocates on every update.** For example,
  `title={syncLabel()}` compiles to `$ => syncLabel($)()`. That makes a new
  closure each time the getter runs, on every update, for every binding that
  calls a component function. If lifted functions that are only ever called
  (never passed on) were lifted uncurried as `function syncLabel($, ...args)`,
  with calls written `syncLabel($, ...)`, those allocations would go. A
  handler, or a function passed on as a value, would still need the curried
  form.
- **Converting from classes: shadowing.** Turning `this.x` into `x` breaks,
  without any error, wherever a method used a local, parameter or import
  named like a field or method:
  - `let team = await teamGet(this.team.id); ... this.team = team` became
    `team = team`.
  - `tabs.map(([tab]) => tab === this.tab)` became always true.
  - A method `swapAll` calling an imported `swapAll` became recursion.

  Typecheck caught some of these and missed others. Soccer found about a
  dozen, in 8 of its 16 files, flagged by a script that lists bare
  identifiers in a class with a member's name. The compiler could warn when a lifted function calls itself by a name
  that's also imported.

## Results

Against the original pages (master, `html-template-tag-stream`) and tsx-class:
production builds, desktop Chromium, 5-run medians, run in both orders.

| | master | tsx-class | tsx-closure |
|---|---|---|---|
| Heap after GC, match page | 2,519 KB | 2,628 KB | 2,658 KB |
| 50 page changes, script time | 26.5 ms | 26 ms | 28.5 ms |
| Match taps (6 rounds), script time | 154.5 ms | 143 ms | 149 ms |
| JS loaded at startup, gzip | 18.0 KB | 20.1 KB | 20.3 KB |
| All JS, gzip | 53.8 KB | 60.6 KB | 61.6 KB |

The per-instance saving tsx-closure makes in the timer doesn't show in soccer.
A soccer page has few component instances: a heap snapshot of the match page
holds 3,587 closures against tsx-class's 3,592. Meanwhile the lifted module
functions add about 7.5 KB of compiled code. The closure version renders
exactly as tsx-class does (DOM and text compared across 33 page states), and
passes the same 59 e2e and 159 unit tests.

### 2026-12-08: tsx-context against master

tsx-context at 597a1cb (timer 87aa544's compiler) against master at f3d168d,
which now compacts its `` html`...` `` templates (no whitespace text nodes)
and has camelCase ids; this branch has neither commit. Production builds,
desktop Chromium, 5-run medians, run in both orders (the two numbers are the
two passes).

| | master | tsx-context |
|---|---|---|
| Heap after GC, match page | 2,515 / 2,514 KB | 2,644 / 2,639 KB |
| DOM nodes, match page | 387 | 845 / 797 |
| 50 page changes, script time | 27 / 26 ms | 27 / 28 ms |
| Match taps (6 rounds), script time | 156 / 158 ms | 146 / 146 ms |
| Match taps (6 rounds), layout time | 75 / 75 ms | 67 / 68 ms |
| Heap snapshot: DOM ("native") | 183 KB | 273 KB |
| Heap snapshot: compiled code | 605 KB | 650 KB |
| Heap snapshot: closures | 3,403 | 3,578 |
| JS loaded at startup, gzip | 17.8 KB | 20.7 KB |
| JS the match page adds, gzip | 10.3 KB | 10.8 KB |
| All JS (with `sw.js`), gzip per file | 53.4 KB | 62.6 KB |
| `src/web` without tests: lines | 10,171 | 11,583 |
| `src/web` without tests: non-space characters | 247,754 | 274,893 |

Match taps take about 10 ms less script and 8 ms less layout over the
whole workload. Wall time is the same (about 8.3 s), and so is moving
between pages. Everything else costs more: 5% more heap, twice the DOM
nodes since master dropped its whitespace text nodes (606 before), 2.9 KB
more JS at startup, and 11% more source.
