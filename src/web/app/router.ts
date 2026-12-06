// The app's pages, by path (after @jon49/web/app/router.js, for pages that
// are components). A link to one of them, back and forward, and `navigate()`
// render the page in place, from its module (loaded the first time it's
// opened), without loading a new document. The service worker answers a
// reload or a typed address with the app shell, which renders the page the
// same way.
//
// The shell has <header id=header> and <main id=main data-root>; start() takes
// the route table and how to draw the header and title. A page module's
// default export is a PageDef (page.ts): its load() reads what it shows, and
// its view is made from that and rendered into <main>.
import type { LoadContext, PageDef, PageLink, Query } from "./page.js";
import { destroy, enqueue, make, mounted } from "./runtime.js";
import { toast } from "./toast.js";

// The page's module, for its URL (a path can have more than one, by query).
export type Load = (url: URL) => Promise<{ default: PageDef<any> }>;

// A page as the router has it: its module's definition and what it loaded.
export interface Page {
  def: PageDef<any>;
  props: any;
  link: PageLink;
}

export interface RouterOptions {
  // Path (with a trailing slash) -> the page's module.
  routes: Record<string, Load>;
  // The document's title for a page's title.
  title?: (title: string) => string;
  // The <header id=header> for the page, or for a page that failed to render
  // (undefined). Null hides the header.
  header?: (page: Page | undefined) => Promise<HTMLElement | null>;
  // Runs before a page renders, e.g. to note a login from the URL.
  beforeRender?: (url: URL) => unknown;
}

let options: RouterOptions = { routes: {} };

function routeOf(url: URL): Load | undefined {
  if (url.origin !== location.origin) return;
  let path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  return options.routes[path];
}

let current: Page | undefined;
// The address of the page on screen, without its hash.
let drawn: string | undefined;
// Each render takes a number; only the latest one is put on the page.
let latest = 0;

function saveScroll() {
  history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
}

async function headerFor(page: Page | undefined) {
  let header = options.header ? await options.header(page) : null;
  if (header) return header;
  let hidden = document.createElement("header");
  hidden.id = "header";
  hidden.hidden = true;
  return hidden;
}

async function render(url: URL, scrollY: number | null) {
  let n = ++latest;
  let load = routeOf(url);
  if (!load) {
    location.assign(url);
    return;
  }
  let page: Page | undefined, header: HTMLElement, title: string;
  try {
    let def = (await load(url)).default;
    await options.beforeRender?.(url);
    let context: LoadContext = { query: Object.fromEntries(url.searchParams) as Query, url };
    page = { def, props: await def.load(context), link: {} };
    header = await headerFor(page);
    title = def.title(page.props);
  } catch (e) {
    if (n !== latest) return;
    console.error(`Couldn't render ${url}:`, e);
    let messages = (Array.isArray(e) ? e.flat(Infinity) : [e]).map((x: any) =>
      typeof x === "string" ? x : "Oops something happened which shouldn't have!",
    );
    page = undefined;
    header = await headerFor(undefined);
    title = "Not found";
    toast(...messages);
  }
  if (n !== latest) return;

  current = page;
  drawn = sansHash(url);
  for (let { name } of Array.from(document.body.attributes)) document.body.removeAttribute(name);
  document.title = options.title ? options.title(title) : title;
  let oldHeader = document.getElementById("header");
  if (oldHeader) {
    destroy(oldHeader);
    oldHeader.replaceWith(header);
  }
  let main = document.getElementById("main")!;
  destroy(main);
  main.app = undefined;
  main.replaceChildren();
  if (page) {
    // A page with one top-level element goes in <main>; one with more
    // (a <>fragment</>) fills it.
    let root = make(page.def.view, { ...page.props, page: page.link }, main);
    if (root !== main) main.append(root);
  } else {
    main.innerHTML = `<p>Sorry, that page couldn't be shown.</p>`;
  }
  mounted(header);
  mounted(main);
  // As a new document would.
  main.querySelector<HTMLElement>("[autofocus]")?.focus();

  scrollTo(url, scrollY);
  // The first time, for timing scripts.
  if (!performance.getEntriesByName("app:page").length) performance.mark("app:page");
  document.dispatchEvent(new CustomEvent("app:page", { detail: { url: url.href } }));
}

function sansHash(url: URL) {
  return url.origin + url.pathname + url.search;
}

function scrollTo(url: URL, scrollY: number | null) {
  if (scrollY != null) {
    window.scrollTo(0, scrollY);
  } else if (url.hash) {
    document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
  } else {
    window.scrollTo(0, 0);
  }
}

// Opens the app's page at `href`, as a link to it would.
export function navigate(href: string, { replace = false } = {}) {
  let url = new URL(href, location.href);
  if (!routeOf(url)) {
    location.assign(url);
    return Promise.resolve();
  }
  saveScroll();
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  return render(url, null);
}

// Draws the page again, as it now is in the database, where it is scrolled, or
// just what changed if the page can (Page.refresh). After any handler in
// progress, so the two don't draw over each other: a handler that calls it
// mustn't wait for it, as it runs after that handler.
export function refresh() {
  return enqueue(async () => {
    if (current?.link.refresh && (await current.link.refresh())) {
      document.dispatchEvent(new CustomEvent("app:refresh"));
      return;
    }
    await render(new URL(location.href), window.scrollY);
  });
}

// Takes over the app's links, back and forward, and draws the page the
// address names.
export function start(o: RouterOptions) {
  options = o;
  history.scrollRestoration = "manual";

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return;
    let a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download")) return;
    if (a.target && a.target !== "_self") return;
    let url = new URL(a.href);
    if (!routeOf(url)) return;
    // A link to a part of this page.
    let here = new URL(location.href);
    // The browser scrolls to it; remember where this entry was for back.
    if (url.hash && sansHash(url) === sansHash(here)) {
      saveScroll();
      return;
    }
    e.preventDefault();
    navigate(url.href);
  });

  window.addEventListener("popstate", () => {
    let url = new URL(location.href);
    // A link to a part of this page, or back and forward between its parts:
    // the page is already drawn, only the place on it changes.
    if (sansHash(url) === drawn) {
      scrollTo(url, history.state?.scrollY ?? null);
      return;
    }
    render(url, history.state?.scrollY ?? 0);
  });

  return render(new URL(location.href), null);
}
