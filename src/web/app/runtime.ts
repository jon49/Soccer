// What the code compiled from .tsx closure components calls (compiler/, from
// ../timer/src/tsx-closure). A component is a <template> cloned for each
// instance; the elements it changes carry an `x` attribute until getXElements
// picks them up, and its event handlers are `_click="name"` attributes that
// one listener on the document dispatches to the nearest `[data-root]`
// element's `app`: the instance's context.
//
// The compiler lifts a component's functions out of it, to module level, as
// `(context) => (...args) => ...`: made once, and handed an instance's context
// (`$`) when one is needed. The context is one plain object, the instance's
// state: what the lifted code reads of the component's variables, its
// handlers (`$on`, the component's own table of lifted functions) and its
// Bound. That, and the elements it changes, is all an instance keeps. A
// handler's closure is made when the event comes, and dropped after it runs.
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
// - `run($, name, fn, ...args)` runs a function as if the markup had, for
//   code that decides what a tap does itself (match-select.js).
// - The markup between a component's tags (`<Help>...</Help>`) is made by
//   the component that wrote it, with its bindings and handlers
//   (`withContent`), and shown where the component puts `{props.children}`.
// - `innerHTML={html}` sets an element's HTML (the formation's SVG).
// - `value=` and `checked=` set the default (the attribute) as well as the
//   value, as markup would.
// - `$mount` runs once per instance, and `destroy()` is the router's.
import { toast } from "./toast.js";

declare global {
  interface Element {
    app?: Context;
    // The component whose handlers an element in another's content calls.
    owner?: Context;
  }
}

// A handler or hook, made once per component: given an instance's context,
// the function to run.
export type Action = ($: any) => (...args: any[]) => unknown;

// An instance's state. The compiler adds a field for each variable that
// lifted code reads.
export interface Context {
  // The component's handlers by name, and its `$mount` and `$destroy` hooks.
  $on: Record<string, Action>;
  $bound?: Bound;
  [field: string]: any;
}

// A component's second argument: how it updates and hears about its life.
// Destructure it (`{ update, onMount }: Life`); the compiler replaces each.
export interface Life {
  // Writes what changed into the DOM. Code run from the markup does this
  // afterwards; anything else (a timeout, a tick) calls it.
  update(): void;
  // Runs `fn` once the component is in the page. A statement of its own at
  // the top of the component.
  onMount(fn: () => void): void;
  // Runs `fn` when the component is removed. A statement of its own at the
  // top of the component.
  onDestroy(fn: () => void): void;
}

// A component, as code calls it.
export type ComponentFn<P> = (props: P, life: Life) => JSX.Element;

// `update` in a component: writes what changed into the instance's elements.
export function update($: Context) {
  return () => $.$bound?.update();
}

// A callback prop: after it runs (and, if it's async, finishes), the
// component that passed it updates.
export function after<A extends unknown[]>(fn: (...args: A) => unknown, $: Context) {
  return (...args: A) => {
    let result = fn(...args);
    if (result instanceof Promise) return result.finally(() => $.$bound?.update());
    $.$bound?.update();
    return result;
  };
}

// Makes a component from code: its root element, or `host` filled with it
// for one that's a <>fragment</>.
export function make<P>(C: ComponentFn<P>, props: P, host?: Element): HTMLElement {
  return (C as unknown as (props: P, host?: Element) => HTMLElement)(props, host);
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
  let $ = el.owner;
  for (
    let root = $ ? null : el.closest("[data-root]");
    root && !$;
    root = root.parentElement?.closest("[data-root]") ?? null
  ) {
    if (root.app?.$on[name]) $ = root.app;
  }
  let action = $?.$on[name];
  if (!action) return console.warn(`No action ${name} for`, el);
  run($, name, action($), e, el);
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

// Runs `fn` (the handler `name` of the instance `$`) in its turn, then
// updates the instance, shows what it returned, and fires `app:done`.
export function run(
  $: Context | undefined,
  name: string,
  fn: (...args: any[]) => unknown,
  ...args: unknown[]
) {
  // A lifted function renamed to keep clear of the module's names: `swap$1`.
  let action = name.replace(/\$\d+$/, "");
  let started = 0;
  return enqueue(async () => {
    started = performance.now();
    try {
      return await fn(...args);
    } finally {
      $?.$bound?.update();
    }
  }).then(
    (result) => {
      let messages = Array.isArray(result) ? result : typeof result === "string" ? [result] : [];
      if (messages.length) toast(...messages);
      done({ action, started, finished: performance.now() });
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
        console.error(`Action "${action}" failed:`, e);
        toast("Oops something happened which shouldn't have!");
      }
      done({ action, failed: true });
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

// A lifted getter: given the context, and in a list the item and its index.
type Get = ($: Context, item?: any, index?: number) => any;
// A template with its spec and the bindings it writes only once.
interface Spec_ {
  t: HTMLTemplateElement;
  b: Spec;
  o?: Spec;
}
// A component (a function that makes it, maybe with content), or a template.
type Make = Get | Spec_;

interface BlockSpec {
  create($: Context, at: Comment): { update(item?: unknown, index?: number): void };
}

// What a template's elements show, made once per template: [x name, what,
// value], [x name, "child", make] or [x name, block]. The name "" is the
// root. `what` is an attribute, a property (`value`, `checked`, `hidden`,
// ...), "text" for an element's text, or "data" for a `{value}` that shares
// its element with other content. What's written once can also be a "slot",
// where the content given to the component goes, or an "owner": an element
// of that content with a handler, which calls the component that wrote it.
export type Spec = ([string, string, Get] | [string, BlockSpec] | [string, "owner"])[];

let unset = {};

// Writes the bindings that nothing can change, which the instance then
// forgets: what they read is never reassigned.
export function once(
  $: Context,
  root: Element | null,
  x: Record<string, any>,
  spec: Spec,
  item?: unknown,
  index?: number,
) {
  for (let [name, what, get] of spec as [string, string, Get][]) {
    let el = name ? x[name] : root;
    if (what === "owner") el.owner = $;
    else if (what === "slot") {
      let content = get($) as Content | undefined;
      content ? el.replaceWith(content.nodes) : el.remove();
    } else {
      if (what === "data") el = swap(el, document.createTextNode(""));
      set(el, what, get($, item, index));
    }
  }
}

// One instance's elements for a spec, and the values last written to them.
export class Bound {
  nodes: any[] = [];
  last: unknown[] = [];

  constructor(
    readonly c: Context,
    root: Element | null,
    x: Record<string, any>,
    readonly spec: Spec,
    item?: unknown,
    index?: number,
  ) {
    for (let entry of spec) {
      let el = entry[0] ? x[entry[0]] : root;
      if (entry.length === 2)
        this.nodes.push((entry[1] as BlockSpec).create(c, swap(el, document.createComment(""))));
      else if (entry[1] === "data") this.nodes.push(swap(el, document.createTextNode("")));
      else if (entry[1] === "child") {
        let made = made_(entry[2](c, item, index));
        swap(el, made.root);
        this.nodes.push(made.bound ?? null);
      } else this.nodes.push(el);
      this.last.push(unset);
    }
  }

  update(item?: unknown, index?: number) {
    let { c, spec, nodes, last } = this;
    for (let i = 0; i < spec.length; i++) {
      let entry = spec[i];
      if (entry.length === 2) {
        nodes[i].update(item, index);
        continue;
      }
      if (entry[1] === "child") {
        nodes[i]?.update(item, index);
        continue;
      }
      let value = entry[2](c, item, index);
      if (value === last[i]) continue;
      last[i] = value;
      set(nodes[i], entry[1], value);
    }
  }
}

// The markup between a component's tags, made by the component that wrote it
// (`$`), with that component's bindings and handlers: the child shows it at
// `{props.children}`, and the writer updates it.
export class Content {
  nodes: DocumentFragment;
  bound?: Bound;

  constructor($: Context, spec: Spec_) {
    this.nodes = document.importNode(spec.t.content, true);
    let x = getXElements(this.nodes);
    if (spec.o) once($, null, x, spec.o);
    if (!spec.b.length) return;
    this.bound = new Bound($, null, x, spec.b);
    this.bound.update();
  }

  update() {
    this.bound?.update();
  }
}

// A component with content: `make` makes it, given the content.
export function withContent($: Context, spec: Spec_, make: (children: Content) => Element): Made {
  let content = new Content($, spec);
  return { root: make(content), bound: content };
}

// Puts `node` in place of a placeholder <template>.
function swap<T extends Node>(placeholder: Element, node: T) {
  placeholder.replaceWith(node);
  return node;
}

let properties = new Set(["hidden", "disabled", "selected", "open", "required", "multiple"]);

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
  bound?: { update(item?: unknown, index?: number): void };
}

// What a component's function made: its root, or that and its content.
function made_(x: Element | Made): Made {
  return x instanceof Element ? { root: x } : x;
}

function build($: Context, make: Make, item?: unknown, index?: number): Made {
  if (typeof make === "function") return made_(make($, item, index));
  let [root, x] = clone(make.t);
  if (make.o) once($, root, x, make.o, item, index);
  if (!make.b.length) return { root };
  let bound = new Bound($, root, x, make.b, item, index);
  bound.update(item, index);
  return { root, bound };
}

let mountedAlready = new WeakSet<Context>();

// Runs the `$mount` hook of the components in `root` (once each), now that
// it's in the page.
export function mounted(root: Element) {
  for (let el of [root, ...root.querySelectorAll("[data-root]")]) {
    let $ = el.app;
    if (!$ || mountedAlready.has($)) continue;
    mountedAlready.add($);
    $.$on.$mount?.($)();
  }
}

// Runs the `$destroy` hook of the components in `root`, which is leaving the
// page.
export function destroy(root: Element) {
  for (let el of [root, ...root.querySelectorAll("[data-root]")]) {
    let $ = el.app;
    $?.$on.$destroy?.($)();
  }
}

function remove(made: Made) {
  destroy(made.root);
  made.root.remove();
}

// {cond && <X/>}, {cond ? <X/> : <Y/>}
export function when(test: Get, yes?: Make, no?: Make): BlockSpec {
  return { create: ($, at) => new When($, at, test, yes, no) };
}

class When {
  shown?: Made;
  showing?: boolean;
  constructor(
    readonly c: Context,
    readonly at: Comment,
    readonly test: Get,
    readonly yes?: Make,
    readonly no?: Make,
  ) {}

  update(item?: unknown, index?: number) {
    let now = !!this.test(this.c, item, index);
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
  return { create: ($, at) => new Each($, at, list, key, make) };
}

class Each {
  made = new Map<unknown, Made>();
  constructor(
    readonly c: Context,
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
    for (let one of this.list(c, item, index) as Iterable<unknown>) {
      let k = key ? key(c, one, i) : one;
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

// Shows a component in `host`: a component with one top-level element goes at
// the end of it; one with more fills it.
export function mount<P>(host: Element, C: ComponentFn<P>, props: P = {} as P) {
  let root = make(C, props, host);
  if (root !== host) host.append(root);
  mounted(host);
}
