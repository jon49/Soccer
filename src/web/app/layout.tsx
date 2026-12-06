// The header around every page but the match play view: the logo, the theme
// and sync buttons, settings, help, login, and the team's tabs.
import * as db from "../data/global-model.js";
import type { Theme } from "../data/db.js";
import type { Nav } from "./page.js";
import { make, type Life } from "./runtime.js";
import { refresh } from "./router.js";
import { sync } from "./sync.js";

interface Props {
  nav: Nav[];
  theme: Theme | undefined;
  loggedIn: boolean;
  count: number;
}

// The header on the page, for the sync count and the login link.
interface HeaderLink {
  setCount(count: number): void;
  // Shows the Login link in place of Logout.
  loggedOut(): void;
}
let current: HeaderLink | undefined;

export function header() {
  return current;
}

export async function createHeader(nav: Nav[] | undefined) {
  let [{ theme }, loggedIn, updated] = await Promise.all([
    db.settings(),
    db.isLoggedIn(),
    db.updated(),
  ]);
  return make(Header, { nav: nav ?? [], theme, loggedIn, count: updated.length });
}

function Header(props: Props, { update, onMount, onDestroy }: Life) {
  onMount(() => {
    current = { setCount, loggedOut };
  });
  onDestroy(() => {
    current = undefined;
  });
  // The page's theme is <html data-theme> (nimble maps it to color-scheme).
  let saved = props.theme;
  let loggedIn = props.loggedIn;
  let count = props.count;

  function setCount(n: number) {
    count = n;
    update();
  }

  function loggedOut() {
    loggedIn = false;
    update();
  }

  // With no saved theme the page follows the system, so the header offers
  // whichever theme the system isn't showing (app.css hides the other button).
  function followsSystem() {
    return saved !== "light" && saved !== "dark";
  }

  function next() {
    return saved === "dark" ? "light" : "dark";
  }

  function icon(next: string) {
    return next === "dark" ? "\u{1F312}" : "\u{1F31E}";
  }

  function syncLabel() {
    return count
      ? `${count} ${count === 1 ? "change" : "changes"} not synced yet. Tap to sync now.`
      : "Everything is synced. Tap to sync now.";
  }

  async function theme(_: Event, el: HTMLElement) {
    let theme: "dark" | "light" = el.dataset.theme === "dark" ? "dark" : "light";
    await db.setTheme(theme);
    document.documentElement.dataset.theme = theme;
    saved = theme;
  }

  // The sync button: syncs now and says how it went.
  async function syncNow() {
    let result;
    try {
      result = await sync();
    } catch (e) {
      console.error("sync failed", e);
      return "Unknown error!";
    }
    // Drawn after this handler.
    if (result.status === 200) refresh();
    switch (result.status) {
      case 200:
      case 204:
        return [...result.messages, "Synced!"].filter(Boolean);
      case 401:
      case 403:
        loggedIn = false;
        return "You are not logged in!";
      case 503:
        return "Hold your horses! You are syncing too fast!";
      default:
        return "Unknown error!";
    }
  }

  return (
    <header id="header">
      <nav role="navigation">
        <ul>
          <li>
            <a href="/web/teams">
              <img style="height:2.5em;" src="/web/images/soccer.svg" alt="Soccer: your teams" />
            </a>
          </li>
        </ul>
        <ul>
          <li>
            {followsSystem() ? (
              <span id="theme">
                <button
                  type="button"
                  onclick={theme}
                  data-theme="dark"
                  class="theme-system-light"
                  aria-label="Switch to dark theme"
                >
                  &#127762;
                </button>
                <button
                  type="button"
                  onclick={theme}
                  data-theme="light"
                  class="theme-system-dark"
                  aria-label="Switch to light theme"
                >
                  &#127774;
                </button>
              </span>
            ) : (
              <span id="theme" data-theme={saved}>
                <button
                  type="button"
                  onclick={theme}
                  data-theme={next()}
                  aria-label={`Switch to ${next()} theme`}
                >
                  {icon(next())}
                </button>
              </span>
            )}{" "}
            <button
              id="syncCount"
              type="button"
              onclick={syncNow}
              title={syncLabel()}
              aria-label={syncLabel()}
            >
              &#128259; {count ? `(${count})` : ""}
            </button>{" "}
            <a href="/web/settings" role="button" class="nc-button" aria-label="Settings">
              &#9881;
            </a>{" "}
            <button
              type="button"
              class="help-button"
              popovertarget="pageHelp"
              title="How this page works"
              aria-label="How this page works"
            >
              ?
            </button>{" "}
            {loggedIn ? (
              <a id="auth-link" href="/login/?logout" role="button" class="nc-button">
                Logout
              </a>
            ) : (
              <a id="auth-link" href="/login">
                Login
              </a>
            )}
          </li>
        </ul>
      </nav>

      <nav role="navigation">
        <ul class="overflow-auto">
          <li>
            <a href="/web/teams">Teams</a>
          </li>
          {props.nav.map((x) => (
            <li key={x.url}>
              <a href={x.url}>{x.name}</a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
