// What the code compiled from .tsx class components calls (compiler/, from
// ../timer/src/tsx-class). A component is a <template> cloned for each
// instance; the elements it changes carry an `x` attribute until getXElements
// picks them up, and its event handlers are `_click="name"` attributes that
// one listener on the document dispatches to the nearest `[data-root]`
// element's `app` (the component), as `component.name(event, element)`.
// After a handler runs, the component's `update()` writes every binding that
// changed into the DOM.
//
// Everything that's the same for every instance of a class is made once, when
// its module loads: the template, the handlers (its methods), and a spec of
// its bindings, each a function called with the component as `this`. An
// instance holds only its fields, and a Bound: its elements, and the values
// last written to them.
//
// Soccer's changes to ../timer's runtime:
// - Handlers may be async (they read and save IndexedDB). They run one at a
//   time, in the order they were asked for, so one that reads and saves a
//   record finishes before the next reads it; the component updates once its
//   handler is done. A string or list a handler returns, or rejects with (as
//   the validators do), shows as toasts. Each finished handler fires
//   `app:done` on document, with { action: its name }, for the e2e tests.
// - A form's submit never loads a page, and a link with a handler doesn't
//   follow its href: its handler does what it does. After a submit, the page
//   scrolls so the form stays where it was on the screen.
// - `run(component, name, ...args)` runs a method as if the markup had, for
//   code that decides what a tap does itself (match-select.js).
// - `innerHTML={html}` sets an element's HTML (the formation's SVG).
// - `value=` and `checked=` set the default (the attribute) as well as the
//   value, as markup would.
import { toast } from "./toast.js";

declare global {
  interface Element {
    app?: any;
    // The component whose handlers an element in another's content calls.
    owner?: any;
  }
}

// A component. Its fields are its state, its methods its handlers, and its
// render() returns the JSX the compiler turns into its template.
export class Component<P = {}> {
  $bound?: Bound | Content;
  // The component whose root is this one's, if any.
  $outer?: Component<any>;
  constructor(readonly props: P) {}

  render(): JSX.Element {
    throw new Error(`${this.constructor.name} has no render()`);
  }

  // Writes what changed into the DOM. Code run from the markup does this
  // afterwards; anything else (a timeout, a tick) calls it.
  update() {
    this.$bound?.update();
  }

  // Runs once the component is in the page.
  onMount?(): void;
  // Runs when the component is removed.
  onDestroy?(): void;

  $update() {
    this.update();
  }
  $mount() {
    this.onMount?.();
  }
  $destroy() {
    this.onDestroy?.();
  }
}

// --- Events ---

let listening = new Set<string>();

// Listens on the document for these events, in the capture phase so that
// events that don't bubble (a dialog's `close`) are seen too.
export function on(...events: string[]) {
  for (let event of events) {
    if (listening.has(event)) continue;
    listening.add(event);
    document.addEventListener(event, dispatch, true);
  }
}

function dispatch(e: Event) {
  if (!(e.target instanceof Element)) return;
  let el = e.target.closest(`[_${e.type}]`);
  if (!el) return;
  if (e.type === "submit" || (e.type === "click" && el instanceof HTMLAnchorElement))
    e.preventDefault();
  let name = el.getAttribute(`_${e.type}`)!;
  // An element in another component's content calls the component that wrote it.
  let app = el.owner;
  for (
    let root = app ? null : el.closest("[data-root]");
    root && !app;
    root = root.parentElement?.closest("[data-root]") ?? null
  ) {
    if (typeof root.app?.[name] === "function") app = root.app;
  }
  if (typeof app?.[name] !== "function") return console.warn(`No action ${name} for`, el);
  run(app, name, e, el);
  if (e.type === "submit") keepInPlace(el as HTMLElement);
}

// After a form's handler, scrolls the page by however far the form moved, so
// it's back where it was on the screen: a row added above a form pushes the
// page up instead of pushing the form down. Skipped if the page changed.
function keepInPlace(form: HTMLElement) {
  let { id } = form,
    top = form.getBoundingClientRect().top,
    url = location.href;
  enqueue(() => {
    if (location.href !== url) return;
    let el = form.isConnected ? form : id ? document.getElementById(id) : null;
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - top);
  });
}

let queue: Promise<unknown> = Promise.resolve();

// Runs `f` after every handler already asked for.
export function enqueue<T>(f: () => T | Promise<T>): Promise<T> {
  let result = queue.then(f);
  queue = result.catch(() => {});
  return result;
}

// Runs the component's method `name` in its turn, then updates the component,
// shows what it returned, and fires `app:done`.
export function run(c: Component<any>, name: string, ...args: unknown[]) {
  let started = 0;
  return enqueue(async () => {
    started = performance.now();
    try {
      return await (c as any)[name](...args);
    } finally {
      c.$update();
    }
  }).then(
    (result) => {
      let messages = Array.isArray(result) ? result : typeof result === "string" ? [result] : [];
      if (messages.length) toast(...messages);
      done({ action: name, started, finished: performance.now() });
    },
    (e: unknown) => {
      if (typeof e === "string") e = [e];
      if (Array.isArray(e)) {
        // promise-validation rejects with a list, nested for nested validations.
        toast(
          ...e
            .flat(Infinity)
            .map((x: any) => (typeof x === "string" ? x : (x?.message ?? String(x)))),
        );
      } else {
        console.error(`Action "${name}" failed:`, e);
        toast("Oops something happened which shouldn't have!");
      }
      done({ action: name, failed: true });
    },
  );
}

function done(detail: object) {
  document.dispatchEvent(new CustomEvent("app:done", { detail }));
}

// --- Templates ---

export function template(html: string) {
  let t = document.createElement("template");
  t.innerHTML = html;
  return t;
}

// A copy of the template's one element, and the elements in it by their `x`.
export function clone(t: HTMLTemplateElement): [HTMLElement, Record<string, any>] {
  let root = document.importNode(t.content.firstElementChild!, true) as HTMLElement;
  return [root, getXElements(root)];
}

// Fills `host` with a copy of the template, for a component with more than
// one top-level element. Returns its elements by their `x`.
export function fill(host: Element, t: HTMLTemplateElement) {
  let content = document.importNode(t.content, true);
  let x = getXElements(content);
  host.setAttribute("data-root", "");
  host.append(content);
  return x;
}

// The elements under `root` with an `x` attribute, by that name.
export function getXElements(root: ParentNode) {
  let x: Record<string, any> = {};
  for (let el of root.querySelectorAll("[x]")) {
    x[el.getAttribute("x")!] = el;
    el.removeAttribute("x");
  }
  return x;
}

// --- Bindings ---

type Get = (this: any, item?: any, index?: number) => unknown;
// A component (a function that makes it) or a template and its spec.
type Make = Get | { t: HTMLTemplateElement; b: Spec };

interface BlockSpec {
  create(c: Component<any>, at: Comment): { update(item?: unknown, index?: number): void };
}

// What a template's elements show, made once per template: [x name, what,
// value], [x name, "child", make], [x name, "slot", get], [x name, "owner"]
// or [x name, block]. The name "" is the root. `what` is an attribute, a
// property (`value`, `checked`, `hidden`, ...), "text" for an element's text,
// or "data" for a `{value}` that shares its element with other content. A
// "slot" is where the content given to the component goes, and an "owner" an
// element of that content with a handler, which calls the component that
// wrote the content.
export type Spec = ([string, string, Get] | [string, "owner"] | [string, BlockSpec])[];

let unset = {};

// One instance's elements for a spec, and the values last written to them.
export class Bound {
  nodes: any[] = [];
  last: unknown[] = [];

  constructor(
    readonly c: Component<any>,
    root: Element | null,
    x: Record<string, any>,
    readonly spec: Spec,
    item?: unknown,
    index?: number,
  ) {
    for (let entry of spec) {
      let el = entry[0] ? x[entry[0]] : root;
      if (entry[1] === "owner") {
        el.owner = c;
        this.nodes.push(el);
      } else if (entry[1] === "slot") {
        let content = entry[2].call(c) as Content | undefined;
        content ? el.replaceWith(content.nodes) : el.remove();
        this.nodes.push(null);
      } else if (entry.length === 2)
        this.nodes.push(entry[1].create(c, swap(el, document.createComment(""))));
      else if (entry[1] === "data") this.nodes.push(swap(el, document.createTextNode("")));
      else if (entry[1] === "child") {
        let child = entry[2].call(c, item, index) as Component<any>;
        swap(el, child.render());
        this.nodes.push(contentOf(child));
      } else this.nodes.push(el);
      this.last.push(unset);
    }
  }

  update(item?: unknown, index?: number) {
    let { c, spec, nodes, last } = this;
    for (let i = 0; i < spec.length; i++) {
      let entry = spec[i];
      if (entry[1] === "owner" || entry[1] === "slot") continue;
      if (entry.length === 2) {
        nodes[i].update(item, index);
        continue;
      }
      if (entry[1] === "child") {
        nodes[i]?.update(item, index);
        continue;
      }
      let value = entry[2].call(c, item, index);
      if (value === last[i]) continue;
      last[i] = value;
      set(nodes[i], entry[1], value);
    }
  }
}

// The markup between a component's tags, made by the component that wrote it,
// with that component's bindings and handlers: the child shows it at
// `{this.props.children}`, and the writer updates it.
export class Content {
  nodes: DocumentFragment;
  bound: Bound;

  constructor(
    owner: Component<any>,
    t: HTMLTemplateElement,
    spec: Spec,
    item?: unknown,
    index?: number,
  ) {
    this.nodes = document.importNode(t.content, true);
    this.bound = new Bound(owner, null, getXElements(this.nodes), spec, item, index);
    this.bound.update(item, index);
  }

  update(item?: unknown, index?: number) {
    this.bound.update(item, index);
  }
}

// The content given to a component, if any.
export function contentOf(c: Component<any>) {
  let content = (c.props as any)?.children;
  return content instanceof Content ? content : undefined;
}

// Puts `node` in place of a placeholder <template>.
function swap<T extends Node>(placeholder: Element, node: T) {
  placeholder.replaceWith(node);
  return node;
}

let properties = new Set([
  "checked",
  "hidden",
  "disabled",
  "selected",
  "open",
  "required",
  "multiple",
]);

function set(node: Node, what: string, value: unknown) {
  if (what === "text" || what === "data") {
    let text = node instanceof Text ? node : node.firstChild;
    // Rewrite the text node in place rather than replacing it.
    if (text instanceof Text && !text.nextSibling) text.data = String(value ?? "");
    else node.textContent = String(value ?? "");
  } else if (what === "innerHTML") {
    (node as Element).innerHTML = String(value ?? "");
  } else if (what === "value") {
    // The default too (the attribute), as markup with a value has: a
    // selector can find it, and a form's reset() goes back to it.
    let s = String(value ?? "");
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)
      node.defaultValue = s;
    (node as HTMLInputElement).value = s;
  } else if (what === "checked") {
    (node as HTMLInputElement).defaultChecked = !!value;
    (node as HTMLInputElement).checked = !!value;
  } else if (properties.has(what)) {
    (node as any)[what] = !!value;
  } else if (value == null || value === false) {
    (node as Element).removeAttribute(what);
  } else {
    (node as Element).setAttribute(what, value === true ? "" : String(value));
  }
}

// --- Blocks ---

interface Made {
  root: Element;
  bound?: Bound | Content;
}

function build(c: Component<any>, make: Make, item?: unknown, index?: number): Made {
  if (typeof make === "function") {
    let child = make.call(c, item, index) as Component<any>;
    return { root: child.render(), bound: contentOf(child) };
  }
  let [root, x] = clone(make.t);
  let bound = new Bound(c, root, x, make.b, item, index);
  bound.update(item, index);
  return { root, bound };
}

// Calls `$mount` on the components in `root` (once), now that it's in the page.
export function mounted(root: Element) {
  for (let el of [root, ...root.querySelectorAll("[data-root]")]) {
    for (let app = el.app; app; app = app.$outer) {
      let mount = app.$mount;
      if (typeof mount !== "function") continue;
      app.$mount = null;
      mount.call(app);
    }
  }
}

// Calls `$destroy` on the components in `root`, which is leaving the page.
export function destroy(root: Element) {
  for (let el of [root, ...root.querySelectorAll("[data-root]")]) {
    for (let app = el.app; app; app = app.$outer) app.$destroy?.();
  }
}

function remove(made: Made) {
  destroy(made.root);
  made.root.remove();
}

// {cond && <X/>}, {cond ? <X/> : <Y/>}
export function when(test: Get, yes?: Make, no?: Make): BlockSpec {
  return { create: (c, at) => new When(c, at, test, yes, no) };
}

class When {
  shown?: Made;
  showing?: boolean;
  constructor(
    readonly c: Component<any>,
    readonly at: Comment,
    readonly test: Get,
    readonly yes?: Make,
    readonly no?: Make,
  ) {}

  update(item?: unknown, index?: number) {
    let now = !!this.test.call(this.c, item, index);
    if (now === this.showing) {
      this.shown?.bound?.update(item, index);
      return;
    }
    this.showing = now;
    if (this.shown) remove(this.shown);
    let make = now ? this.yes : this.no;
    this.shown = make && build(this.c, make, item, index);
    if (!this.shown) return;
    this.at.before(this.shown.root);
    if (this.at.isConnected) mounted(this.shown.root);
  }
}

// {list.map(item => <X key={...} />)}: one per item, by key (else the item
// itself), in the list's order.
export function each(list: Get, key: Get | null, make: Make): BlockSpec {
  return { create: (c, at) => new Each(c, at, list, key, make) };
}

class Each {
  made = new Map<unknown, Made>();
  constructor(
    readonly c: Component<any>,
    readonly at: Comment,
    readonly list: Get,
    readonly key: Get | null,
    readonly make: Make,
  ) {}

  update(item?: unknown, index?: number) {
    let { c, key } = this;
    let next = new Map<unknown, Made>();
    let fresh: Made[] = [];
    let i = 0;
    for (let one of this.list.call(c, item, index) as Iterable<unknown>) {
      let k = key ? key.call(c, one, i) : one;
      let made = this.made.get(k);
      if (made) {
        this.made.delete(k);
        made.bound?.update(one, i);
      } else {
        made = build(c, this.make, one, i);
        fresh.push(made);
      }
      next.set(k, made);
      i++;
    }
    for (let gone of this.made.values()) remove(gone);
    this.made = next;
    // Back to front, moving only what isn't already in place.
    let parent = this.at.parentNode!;
    let ref: Node = this.at;
    let all = [...next.values()];
    for (let j = all.length - 1; j >= 0; j--) {
      let root = all[j].root;
      if (root.nextSibling !== ref) parent.insertBefore(root, ref);
      ref = root;
    }
    if (this.at.isConnected) for (let made of fresh) mounted(made.root);
  }
}

// A callback prop: after it runs (and, if it's async, finishes), the
// component that passed it updates.
export function after<A extends unknown[]>(fn: (...args: A) => unknown, c: Component<any>) {
  return (...args: A) => {
    let result = fn(...args);
    if (result instanceof Promise) return result.finally(() => c.update());
    c.update();
    return result;
  };
}

// Shows a component in `host`: a component with one top-level element goes at
// the end of it; one with more fills it.
export function mount<P>(host: Element, C: new (props: P) => Component<P>, props: P = {} as P) {
  // A component with a <>fragment</> renders into the host it's given.
  let c = new C(props) as Component<P> & { render(host: Element): Element };
  let root = c.render(host);
  if (root !== host) host.append(root);
  mounted(host);
}
