import type { SpaceMember } from "../data/share-api.js";
import { definePage, type LoadContext, type PageProps } from "../app/page.js";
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

async function loadMembers(teamId: string): Promise<Members> {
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

async function load({ query }: LoadContext): Promise<Props> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let team = await teamGet(teamId);
  let shared = isSharedTeamId(team.id);
  return {
    team,
    invite: shared && query.invite ? query.invite : undefined,
    scheduleError: !!query.scheduleError,
    members: shared ? await loadMembers(team.id as string) : { members: [] },
  };
}

function Share(props: PageProps<Props>) {
  let team = props.team;
  let invite = props.invite;
  // Which of the invite link's buttons copied it: "copy", or "share" with
  // no share sheet.
  let copied = "";
  let members = props.members;

  function shared() {
    return isSharedTeamId(team.id);
  }

  function inviteHref() {
    return invite ? inviteUrl(invite) : "";
  }

  function leaveQuestion() {
    return members.members.length <= 1
      ? "You're the only coach on this team. Leaving deletes the team and all its games for good. Leave anyway?"
      : "Leave this team? It will be removed from this device.";
  }

  // Copies the invite link, or selects it to copy by hand.
  async function copy(by: string) {
    try {
      await navigator.clipboard.writeText(inviteHref());
      copied = by;
    } catch {
      (document.getElementById("invite-link") as HTMLInputElement | null)?.select();
    }
  }

  function copyInvite() {
    return copy("copy");
  }

  async function shareInvite() {
    if (!navigator.share) return copy("share");
    await navigator.share({ title: "Join my team", url: inviteHref() }).catch(() => {});
  }

  async function share() {
    let teamId = team.id;
    if (isSharedTeamId(teamId)) return reject("This team is already shared.");
    if (!(await globalDb.isLoggedIn())) {
      header()?.loggedOut();
      return "Log in to share a team.";
    }
    let fresh = await teamGet(teamId);

    let created = await spaceCreate();
    if (!created.ok) return reject(`Could not share the team. ${created.message}`);
    let space = created.json.space;

    await teamMoveLocal(teamId, space, () => true);
    await syncQuietly();

    let url = `/web/share?teamId=${space}`;
    if (fresh.scheduleFileId) {
      // Republishing tags the page with the space so every coach can update
      // it. The parents' link doesn't change.
      try {
        await publishTeamSchedule(await teamGet(space));
      } catch (err) {
        console.error("schedule republish after sharing failed", err);
        url += "&scheduleError=1";
      }
    }

    let made = await spaceInviteCreate(space);
    if (made.ok) {
      url += `&invite=${encodeURIComponent(made.json.code)}&expires=${made.json.expires}`;
    }

    await navigate(url, { replace: true });
  }

  async function createInvite() {
    let made = await spaceInviteCreate(team.id as string);
    if (!made.ok) return reject(`Could not create an invite link. ${made.message}`);
    invite = made.json.code;
    copied = "";
  }

  async function removeCoach(e: Event, form: HTMLFormElement, user: string) {
    if (!confirmed(e, form)) return;
    if (!/^[\w-]+$/.test(user)) return reject("Unknown coach.");
    let teamId = team.id as string;
    let removed = await spaceMemberRemove(teamId, user);
    if (!removed.ok && removed.status !== 404) {
      return reject(`Could not remove the coach. ${removed.message}`);
    }
    members = await loadMembers(teamId);
    return "Coach removed.";
  }

  async function leave(e: Event, form: HTMLFormElement) {
    if (!confirmed(e, form)) return;
    let teamId = team.id as string;
    let left = await spaceMemberRemove(teamId, "me");
    // 404: we were already removed, or the team is gone. Either way, forget it.
    if (!left.ok && left.status !== 404) {
      return reject(`Could not leave the team. ${left.message}`);
    }
    await spacesForget([teamId]);
    await navigate("/web/teams", { replace: true });
  }

  return (
    <>
      <h2>
        Share {team.name} ({team.year})
      </h2>

      {!shared() && (
        <p>
          Sharing gives another coach full access to this team: players, games, matches, and stats.
          Every coach on a shared team can edit it, invite others, and remove anyone. Only one coach
          should run a given match.
        </p>
      )}
      {!shared() && <p>You need to be online and logged in to share.</p>}
      {!shared() && (
        <form onsubmit={share}>
          <button>Share this team</button>
        </form>
      )}

      {shared() && props.scheduleError && (
        <p>
          <strong>The published schedule could not be moved to the shared team.</strong> Other
          coaches can't republish it until you republish it from the Games page.
        </p>
      )}
      {shared() && (
        <div id="invite">
          <form onsubmit={createInvite}>
            <button>{invite ? "Create another invite link" : "Invite another coach"}</button>
          </form>
          {invite && (
            <p>
              Send this link to the coach you want to add. It works for one person and expires in 7
              days.
            </p>
          )}
          {invite && <input id="invite-link" type="text" readonly value={inviteHref()} />}
          {invite ? " " : ""}
          {invite && (
            <button type="button" onclick={copyInvite}>
              {copied === "copy" ? "Copied!" : "Copy"}
            </button>
          )}
          {invite ? " " : ""}
          {invite && (
            <button type="button" onclick={shareInvite}>
              {copied === "share" ? "Copied!" : "Share"}
            </button>
          )}
        </div>
      )}
      {shared() && <h3>Coaches on this team</h3>}
      {shared() && (
        <div id="members">
          {members.error && <p>{members.error}</p>}
          {!members.error && (
            <ul class="list">
              {members.members.map((member) => (
                <li key={member.user}>
                  <span>
                    {member.email}
                    {member.me ? " (you)" : ""}
                  </span>
                  {member.me ? (
                    <form onsubmit={leave}>
                      <button data-confirm={leaveQuestion()}>Leave team</button>
                    </form>
                  ) : (
                    <form onsubmit={(e, form) => removeCoach(e, form, member.user)}>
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

export default definePage({
  load,
  title({ team }: Props) {
    return `Share - ${team.name} (${team.year})`;
  },
  nav({ team }: Props) {
    return teamNav(team.id);
  },
  view: Share,
});
