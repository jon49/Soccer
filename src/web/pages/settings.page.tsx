import { entries } from "idb-keyval";
import * as globalDb from "../data/global-model.js";
import { reject } from "../data/utils.js";
import { header } from "../app/layout.js";
import { Page } from "../app/page.js";
import { confirmed } from "../app/form.js";
import { navigate } from "../app/router.js";
import { deleteAccount, deleteLocalData } from "../data/account.js";

interface Props {
  disableAutoSyncDuringGame: boolean;
  hideHelp: boolean;
  loggedIn: boolean;
  // Changes not synced yet.
  unsynced: number;
}

export default class Settings extends Page<Props> {
  loggedIn = this.props.loggedIn;

  static async load(): Promise<Props> {
    let [{ disableAutoSyncDuringGame, hideHelp }, loggedIn, updated] = await Promise.all([
      globalDb.settings(),
      globalDb.isLoggedIn(),
      globalDb.updated(),
    ]);
    return {
      disableAutoSyncDuringGame: !!disableAutoSyncDuringGame,
      hideHelp: !!hideHelp,
      loggedIn,
      unsynced: updated.length,
    };
  }

  title() {
    return "Settings";
  }

  // Deleting everything on this device, for a shared phone or a fresh start.
  // What it costs depends on whether the data is backed up.
  localDataWarning() {
    let { loggedIn, unsynced } = this.props;
    let changes = `${unsynced} ${unsynced === 1 ? "change" : "changes"}`;
    return !loggedIn
      ? "You aren't logged in, so nothing here is backed up: it will be gone for good."
      : unsynced
        ? `${changes} on this device haven't synced yet and will be lost. Tap the sync button at the top first to keep them.`
        : "Everything here has synced, so logging in again brings it back.";
  }

  deleteLocalDataQuestion() {
    let { loggedIn, unsynced } = this.props;
    let undo =
      loggedIn && !unsynced ? "You can get it back by logging in." : "This can't be undone.";
    return `Delete all the data on this device? ${undo}`;
  }

  async exportData() {
    let all = await entries();
    let data: Record<string, unknown> = {};
    for (let [k, v] of all) {
      if (!v || typeof v !== "object" || !("_rev" in v)) continue;
      let key = Array.isArray(k) ? JSON.stringify(k) : String(k);
      data[key] = v;
    }
    let json = JSON.stringify(data, (_, v) => (v instanceof Set ? Array.from(v) : v), 2);
    let filename = `soccer-data-${new Date().toISOString().slice(0, 10)}.json`;
    let url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    let a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  }

  async deleteAccount(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    let status = await deleteAccount();
    if (status === 401) {
      header()?.loggedOut();
      return "Log in again, then delete your account.";
    }
    if (status === 0) {
      return reject("You appear to be offline. Connect to the internet and try again.");
    }
    if (status < 200 || status >= 300) {
      return reject(`Could not delete your account (status ${status}).`);
    }
    this.loggedIn = false;
    header()?.loggedOut();
    return "Your account and its data were deleted.";
  }

  // Then off to the Teams page, which starts over with the welcome.
  async deleteLocalData(e: Event, el: HTMLElement) {
    if (!confirmed(e, el)) return;
    await deleteLocalData();
    await navigate("/web/teams", { replace: true });
    return "Saved!";
  }

  async autoSync(e: Event) {
    let current = await globalDb.settings();
    await globalDb.setSettings({
      ...current,
      disableAutoSyncDuringGame: (e.target as HTMLInputElement).checked,
    });
    return "Saved!";
  }

  async help(e: Event) {
    let current = await globalDb.settings();
    await globalDb.setSettings({ ...current, hideHelp: !(e.target as HTMLInputElement).checked });
    return "Saved!";
  }

  render() {
    return (
      <>
        <h2>Settings</h2>

        <form class="form" onchange={this.autoSync}>
          <div>
            <label>
              <input
                type="checkbox"
                name="disableAutoSyncDuringGame"
                checked={this.props.disableAutoSyncDuringGame}
              />{" "}
              Disable auto-sync during games
            </label>
            <p class="muted">
              When on, the app will not auto-sync while you are on a match page. You can still tap
              the sync button to sync manually.
            </p>
          </div>
        </form>

        <form class="form" onchange={this.help}>
          <div>
            <label>
              <input type="checkbox" name="showHelp" checked={!this.props.hideHelp} /> Show the
              Getting started steps
            </label>
            <p class="muted">
              Shows the Getting started steps on a team until its first game. The ? at the top of a
              page always explains that page.
            </p>
          </div>
        </form>

        <h3>Data</h3>
        <p>
          <button type="button" class="nc-button" onclick={this.exportData}>
            Download data as JSON
          </button>
        </p>
        <p>Saves all synced app data to a JSON file on your device.</p>

        <section id="localData" class="danger-zone">
          <h3>Delete data on this device</h3>
          <p>
            Removes every team, player, game and stat from this device
            {this.props.loggedIn ? " and logs it out" : ""}.{" "}
            {this.props.loggedIn ? "Your account and what it has synced stay on the server." : ""}
          </p>
          <p>
            <strong>{this.localDataWarning()}</strong>
          </p>
          <button
            class="danger"
            type="button"
            data-confirm={this.deleteLocalDataQuestion()}
            onclick={this.deleteLocalData}
          >
            Delete data on this device
          </button>
        </section>

        {this.loggedIn ? (
          <section id="account" class="danger-zone">
            <h3>Delete account</h3>
            <p>
              Permanently deletes your account and the teams, games and stats you've synced, from
              the server and from this device. Teams you share with other coaches stay with them.
              This can't be undone.
            </p>
            <p>
              Other devices you use this app on keep their own copy of your data. They are logged
              out the next time they sync, but the data stays on each of them until you tap{" "}
              <em>Delete data on this device</em> there.
            </p>
            <button
              class="danger"
              type="button"
              data-confirm="Delete your account and all of its data? This can't be undone. Other devices keep their copy until you remove it there."
              onclick={this.deleteAccount}
            >
              Delete account
            </button>
          </section>
        ) : (
          <div id="account"></div>
        )}
      </>
    );
  }
}
