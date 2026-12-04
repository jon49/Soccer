import type { SpaceMember } from "../data/share-api.js";
import { Page, type LoadContext } from "../app/page.js";
import { confirmed } from "../app/form.js";
import { header } from "../app/layout.js";
import { navigate } from "../app/router.js";
import * as globalDb from "../data/global-model.js";
import sync from "../data/sync.js";
import type { Team } from "../data/db.js";
import {
  inviteUrl,
  spaceCreate,
  spaceInviteCreate,
  spaceMemberRemove,
  spaceMembers,
} from "../data/share-api.js";
import { isSharedTeamId, teamGet } from "../data/repo-team.js";
import { publishTeamSchedule } from "../data/repo-schedule.js";
import { spacesForget, teamMoveLocal } from "../data/repo-share.js";
import { reject } from "../data/utils.js";
import { queryTeamIdValidator } from "../data/validators.js";
import { validateObject } from "promise-validation";
import { teamNav } from "./_shared-views.js";

async function syncQuietly() {
  try {
    return (await sync()).status;
  } catch (err) {
    console.error("sync after sharing change failed", err);
    return 0;
  }
}

// Who the team is shared with, or why that couldn't be loaded.
interface Members {
  members: SpaceMember[];
  error?: string;
}

async function members(teamId: string): Promise<Members> {
  let result = await spaceMembers(teamId);
  return result.ok
    ? { members: result.json.members }
    : { members: [], error: `Could not load who this team is shared with. ${result.message}` };
}

interface Props {
  team: Team;
  // The invite link made when the team was shared, from the query.
  invite?: string;
  scheduleError: boolean;
  members: Members;
}

export default class Share extends Page<Props> {
  team = this.props.team;
  invite = this.props.invite;
  members = this.props.members;

  static async load({ query }: LoadContext): Promise<Props> {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let team = await teamGet(teamId);
    let shared = isSharedTeamId(team.id);
    return {
      team,
      invite: shared && query.invite ? query.invite : undefined,
      scheduleError: !!query.scheduleError,
      members: shared ? await members(team.id as string) : { members: [] },
    };
  }

  title() {
    return `Share - ${this.team.name} (${this.team.year})`;
  }

  nav() {
    return teamNav(this.team.id);
  }

  shared() {
    return isSharedTeamId(this.team.id);
  }

  inviteUrl() {
    return this.invite ? inviteUrl(this.invite) : "";
  }

  leaveQuestion() {
    return this.members.members.length <= 1
      ? "You're the only coach on this team. Leaving deletes the team and all its games for good. Leave anyway?"
      : "Leave this team? It will be removed from this device.";
  }

  // The invite link's Copy button.
  async copyInvite(_: Event, button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(button.dataset.url ?? "");
      button.textContent = "Copied!";
    } catch {
      (document.getElementById("invite-link") as HTMLInputElement | null)?.select();
    }
  }

  async shareInvite(e: Event, button: HTMLButtonElement) {
    if (!navigator.share) return this.copyInvite(e, button);
    await navigator.share({ title: "Join my team", url: button.dataset.url }).catch(() => {});
  }

  async share() {
    let teamId = this.team.id;
    if (isSharedTeamId(teamId)) return reject("This team is already shared.");
    if (!(await globalDb.isLoggedIn())) {
      header()?.loggedOut();
      return "Log in to share a team.";
    }
    let team = await teamGet(teamId);

    let created = await spaceCreate();
    if (!created.ok) return reject(`Could not share the team. ${created.message}`);
    let space = created.json.space;

    await teamMoveLocal(teamId, space, () => true);
    await syncQuietly();

    let url = `/web/share?teamId=${space}`;
    if (team.scheduleFileId) {
      // Republishing tags the page with the space so every coach can update
      // it. The parents' link doesn't change.
      try {
        await publishTeamSchedule(await teamGet(space));
      } catch (err) {
        console.error("schedule republish after sharing failed", err);
        url += "&scheduleError=1";
      }
    }

    let invite = await spaceInviteCreate(space);
    if (invite.ok) {
      url += `&invite=${encodeURIComponent(invite.json.code)}&expires=${invite.json.expires}`;
    }

    await navigate(url, { replace: true });
  }

  async createInvite() {
    let invite = await spaceInviteCreate(this.team.id as string);
    if (!invite.ok) return reject(`Could not create an invite link. ${invite.message}`);
    this.invite = invite.json.code;
  }

  async removeCoach(e: Event, form: HTMLFormElement) {
    if (!confirmed(e, form)) return;
    let user = form.dataset.user;
    if (!user || !/^[\w-]+$/.test(user)) return reject("Unknown coach.");
    let teamId = this.team.id as string;
    let removed = await spaceMemberRemove(teamId, user);
    if (!removed.ok && removed.status !== 404) {
      return reject(`Could not remove the coach. ${removed.message}`);
    }
    this.members = await members(teamId);
    return "Coach removed.";
  }

  async leave(e: Event, form: HTMLFormElement) {
    if (!confirmed(e, form)) return;
    let teamId = this.team.id as string;
    let left = await spaceMemberRemove(teamId, "me");
    // 404: we were already removed, or the team is gone. Either way, forget it.
    if (!left.ok && left.status !== 404) {
      return reject(`Could not leave the team. ${left.message}`);
    }
    await spacesForget([teamId]);
    await navigate("/web/teams", { replace: true });
  }

  render() {
    return (
      <>
        <h2>
          Share {this.team.name} ({this.team.year})
        </h2>

        {!this.shared() && (
          <p>
            Sharing gives another coach full access to this team: players, games, matches, and
            stats. Every coach on a shared team can edit it, invite others, and remove anyone. Only
            one coach should run a given match.
          </p>
        )}
        {!this.shared() && <p>You need to be online and logged in to share.</p>}
        {!this.shared() && (
          <form onsubmit={this.share}>
            <button>Share this team</button>
          </form>
        )}

        {this.shared() && this.props.scheduleError && (
          <p>
            <strong>The published schedule could not be moved to the shared team.</strong> Other
            coaches can't republish it until you republish it from the Games page.
          </p>
        )}
        {this.shared() && (
          <div id="invite">
            <form onsubmit={this.createInvite}>
              <button>{this.invite ? "Create another invite link" : "Invite another coach"}</button>
            </form>
            {this.invite && (
              <p>
                Send this link to the coach you want to add. It works for one person and expires in
                7 days.
              </p>
            )}
            {this.invite && (
              <input id="invite-link" type="text" readonly value={this.inviteUrl()} />
            )}
            {this.invite ? " " : ""}
            {this.invite && (
              <button type="button" onclick={this.copyInvite} data-url={this.inviteUrl()}>
                Copy
              </button>
            )}
            {this.invite ? " " : ""}
            {this.invite && (
              <button type="button" onclick={this.shareInvite} data-url={this.inviteUrl()}>
                Share
              </button>
            )}
          </div>
        )}
        {this.shared() && <h3>Coaches on this team</h3>}
        {this.shared() && (
          <div id="members">
            {this.members.error && <p>{this.members.error}</p>}
            {!this.members.error && (
              <ul class="list">
                {this.members.members.map((member) => (
                  <li key={member.user}>
                    <span>
                      {member.email}
                      {member.me ? " (you)" : ""}
                    </span>
                    {member.me ? (
                      <form onsubmit={this.leave}>
                        <button data-confirm={this.leaveQuestion()}>Leave team</button>
                      </form>
                    ) : (
                      <form onsubmit={this.removeCoach} data-user={member.user}>
                        <button
                          data-confirm={`Remove ${member.email} from this team? They lose access the next time they sync.`}
                        >
                          Remove
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </>
    );
  }
}
