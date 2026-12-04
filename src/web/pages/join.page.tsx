import { Page, type LoadContext } from "../app/page.js";
import { header } from "../app/layout.js";
import * as globalDb from "../data/global-model.js";
import { get } from "../data/db.js";
import { inviteAccept, invitePreview } from "../data/share-api.js";
import sync from "../data/sync.js";
import { reject } from "../data/utils.js";

const EXPIRED = "This invite has expired or was already used. Ask for a new one.";

const codePattern = /^[0-9a-f-]{36}$/i;

interface Props {
  code: string;
  // A message, and the way back to the teams; the login link; or the
  // question, from whom.
  kind: "message" | "login" | "ask";
  message?: string;
  invitedBy?: string;
}

export default class Join extends Page<Props> {
  kind = this.props.kind;
  message = this.props.message;

  static async load({ query }: LoadContext): Promise<Props> {
    let code = query.code ?? "";
    if (!codePattern.test(code)) {
      return { code, kind: "message", message: "This invite link is missing its code." };
    }
    if (!(await globalDb.isLoggedIn())) return { code, kind: "login" };

    let preview = await invitePreview(code);
    if (!preview.ok) {
      if (preview.status === 401) return { code, kind: "login" };
      return {
        code,
        kind: "message",
        message: preview.status === 404 ? EXPIRED : preview.message,
      };
    }
    if (preview.json.member) {
      return { code, kind: "message", message: "You're already on this team." };
    }
    return { code, kind: "ask", invitedBy: preview.json.invitedBy };
  }

  title() {
    return "Join a team";
  }

  loginUrl() {
    return `/login/?return=${encodeURIComponent(`/web/join/?code=${this.props.code}`)}`;
  }

  async accept() {
    let accepted = await inviteAccept(this.props.code);
    if (!accepted.ok) {
      if (accepted.status === 401) {
        header()?.loggedOut();
        return "Log in to join this team.";
      }
      return reject(accepted.status === 404 ? EXPIRED : accepted.message);
    }

    // The new space shows up in this sync's membership list, and with no
    // cursor yet it pulls the team's whole history.
    try {
      await sync();
    } catch (err) {
      console.error("sync after joining failed", err);
    }
    let team = await get<{ name?: string; year?: string }>(["team", accepted.json.space]);
    let message = team?.name
      ? `You joined ${team.name} (${team.year}).`
      : "You joined the team. It will show up after the next sync.";

    this.kind = "message";
    this.message = message;
    return message;
  }

  render() {
    return (
      <>
        <h2>Join a team</h2>
        <div id="join">
          {this.kind === "message" && <p>{this.message}</p>}
          {this.kind === "message" && (
            <p>
              <a href="/web/teams">Go to your teams</a>
            </p>
          )}
          {this.kind === "login" && <p>Log in to join this team.</p>}
          {this.kind === "login" && (
            <p>
              <a href={this.loginUrl()} role="button" class="nc-button">
                Log in
              </a>
            </p>
          )}
          {this.kind === "ask" && (
            <p>
              Join the team shared by <strong>{this.props.invitedBy}</strong>?
            </p>
          )}
          {this.kind === "ask" && <p>You'll both be able to edit everything on it.</p>}
          {this.kind === "ask" && (
            <form onsubmit={this.accept}>
              <button>Join</button>{" "}
              <a href="/web/teams" role="button" class="nc-button">
                Cancel
              </a>
            </form>
          )}
        </div>
      </>
    );
  }
}
