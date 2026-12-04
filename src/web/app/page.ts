// What a page module (pages/*.page.tsx) exports: a component class whose
// static `load()` reads what the page shows from IndexedDB, given its URL.
// The router (router.ts, started in main.ts) imports the module the first
// time its page is opened, makes the page from what `load()` returned, and
// renders it into <main id=main>.
import { Component } from "./runtime.js";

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

export abstract class Page<P = {}> extends Component<P> {
  // The document's title.
  abstract title(): string;

  // The team's tabs, below the header.
  nav(): Nav[] | undefined {
    return undefined;
  }

  // Just the page, without the header: the match play view, which fills the
  // screen.
  bare = false;

  // After a sync brought new data: draws what changed in place, and says so,
  // instead of the router drawing the whole page again (which loses what the
  // user was doing).
  async refresh(): Promise<boolean> {
    return false;
  }
}

export interface PageClass<P = any> {
  load(o: LoadContext): Promise<P>;
  new (props: P): Page<P>;
}
