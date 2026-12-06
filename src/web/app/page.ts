// What a page module (pages/*.page.tsx) exports: `definePage({ ... })`, with
// `load()`, which reads what the page shows from IndexedDB, given its URL, and
// `view`, the component the router makes from what `load()` returned and
// renders into <main id=main>. The router (router.ts, started in main.ts)
// imports the module the first time its page is opened.
import type { ComponentFn } from "./runtime.js";

// The page's URL search params.
export type Query = Record<string, string | undefined>;

export interface LoadContext {
  query: Query;
  url: URL;
}

export interface Nav {
  name: string;
  url: string;
}

// What a page's view can hand the router while it's on the page.
export interface PageLink {
  // After a sync brought new data: draws what changed in place, and says so,
  // instead of the router drawing the whole page again (which loses what the
  // user was doing).
  refresh?: () => Promise<boolean>;
}

// The props a page's view gets: what load() read, and its link to the router.
export type PageProps<P> = P & { page: PageLink };

export interface PageDef<P> {
  load(o: LoadContext): Promise<P>;
  // The document's title.
  title(props: P): string;
  // The team's tabs, below the header.
  nav?(props: P): Nav[] | undefined;
  // Just the page, without the header: the match play view, which fills the
  // screen.
  bare?: boolean;
  view: ComponentFn<PageProps<P>>;
}

export function definePage<P>(page: PageDef<P>): PageDef<P> {
  return page;
}
