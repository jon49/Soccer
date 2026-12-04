// The header around every page but the match play view: the logo, the theme
// and sync buttons, settings, help, login, and the team's tabs.
import * as db from "../data/global-model.js";
import type { Theme } from "../data/db.js";
import type { Nav } from "./page.js";
import { Component } from "./runtime.js";
import { refresh } from "./router.js";
import { sync } from "./sync.js";

interface Props {
  nav: Nav[];
  theme: Theme | undefined;
  loggedIn: boolean;
  count: number;
}

// The header on the page, for the sync count and the login link.
let current: Header | undefined;

export function header() {
  return current;
}

export class Header extends Component<Props> {
  // The page's theme is <html data-theme> (nimble maps it to color-scheme).
  saved = this.props.theme;
  loggedIn = this.props.loggedIn;
  count = this.props.count;

  static async create(nav: Nav[] | undefined) {
    let [{ theme }, loggedIn, updated] = await Promise.all([
      db.settings(),
      db.isLoggedIn(),
      db.updated(),
    ]);
    return new Header({ nav: nav ?? [], theme, loggedIn, count: updated.length }).render();
  }

  onMount() {
    current = this;
  }

  onDestroy() {
    if (current === this) current = undefined;
  }

  setCount(count: number) {
    this.count = count;
    this.update();
  }

  // Shows the Login link in place of Logout.
  loggedOut() {
    this.loggedIn = false;
    this.update();
  }

  // With no saved theme the page follows the system, so the header offers
  // whichever theme the system isn't showing (app.css hides the other button).
  followsSystem() {
    return this.saved !== "light" && this.saved !== "dark";
  }

  next() {
    return this.saved === "dark" ? "light" : "dark";
  }

  icon(next: string) {
    return next === "dark" ? "\u{1F312}" : "\u{1F31E}";
  }

  syncLabel() {
    let count = this.count;
    return count
      ? `${count} ${count === 1 ? "change" : "changes"} not synced yet. Tap to sync now.`
      : "Everything is synced. Tap to sync now.";
  }

  async theme(_: Event, el: HTMLElement) {
    let theme: "dark" | "light" = el.dataset.theme === "dark" ? "dark" : "light";
    await db.setTheme(theme);
    document.documentElement.dataset.theme = theme;
    this.saved = theme;
  }

  // The sync button: syncs now and says how it went.
  async syncNow() {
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
        this.loggedIn = false;
        return "You are not logged in!";
      case 503:
        return "Hold your horses! You are syncing too fast!";
      default:
        return "Unknown error!";
    }
  }

  render() {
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
              {this.followsSystem() ? (
                <span id="theme">
                  <button
                    type="button"
                    onclick={this.theme}
                    data-theme="dark"
                    class="theme-system-light"
                    aria-label="Switch to dark theme"
                  >
                    &#127762;
                  </button>
                  <button
                    type="button"
                    onclick={this.theme}
                    data-theme="light"
                    class="theme-system-dark"
                    aria-label="Switch to light theme"
                  >
                    &#127774;
                  </button>
                </span>
              ) : (
                <span id="theme" data-theme={this.saved}>
                  <button
                    type="button"
                    onclick={this.theme}
                    data-theme={this.next()}
                    aria-label={`Switch to ${this.next()} theme`}
                  >
                    {this.icon(this.next())}
                  </button>
                </span>
              )}{" "}
              <button
                id="syncCount"
                type="button"
                onclick={this.syncNow}
                title={this.syncLabel()}
                aria-label={this.syncLabel()}
              >
                &#128259; {this.count ? `(${this.count})` : ""}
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
              {this.loggedIn ? (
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
            {this.props.nav.map((x) => (
              <li key={x.url}>
                <a href={x.url}>{x.name}</a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
    );
  }
}
