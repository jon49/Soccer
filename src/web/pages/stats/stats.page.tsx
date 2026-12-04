import { Page, type LoadContext, type Query } from "../../app/page.js";
import { StatsView, playersShownQuery } from "./shared.js";
import type { PlayersShown } from "../../data/utils.js";
import { timePlayed } from "./_positions-played.js";
import { playerPoints } from "./_player-points.js";
import { percentagePlayed } from "./_percentage-played.js";
import { StatsTable, type Table } from "./_table.js";
import type { Team, TeamId } from "../../data/db.js";
import { teamGet } from "../../data/repo-team.js";
import { validateObject } from "promise-validation";
import { queryTeamIdValidator } from "../../data/validators.js";
import { teamNav } from "../_shared-views.js";

type StatTab = "timePlayed" | "percentagePlayed" | "activitiesPerformed";

const tabs: [StatTab, string][] = [
  ["timePlayed", "Time played"],
  ["percentagePlayed", "% played"],
  ["activitiesPerformed", "Points"],
];

const tables: Record<StatTab, (o: StatsView) => Promise<Table>> = {
  timePlayed,
  percentagePlayed,
  activitiesPerformed: playerPoints,
};

function tabOf(query: Query): StatTab {
  let tab = tabs.find(([x]) => x === query.handler);
  return tab ? tab[0] : "timePlayed";
}

// The query a tab or a Show / Hide link names: the tab's table, and which
// players it lists.
function statsQuery(teamId: TeamId, tab: StatTab, show: PlayersShown) {
  let query = `?teamId=${teamId}&handler=${tab}`;
  if (show.subs) query += "&subs=1";
  if (show.inactive) query += "&inactive=1";
  return query;
}

// One table at a time, for the tab and players the query names.
async function tableFor(query: Query) {
  return tables[tabOf(query)](await StatsView.create(query));
}

interface Props {
  team: Team;
  tab: StatTab;
  show: PlayersShown;
  table: Table;
}

export default class Stats extends Page<Props> {
  tab = this.props.tab;
  show = this.props.show;
  // The table, in a list of one: a new table is drawn anew.
  tables = [this.props.table];

  static async load({ query }: LoadContext): Promise<Props> {
    let { teamId } = await validateObject(query, queryTeamIdValidator);
    let [team, table] = await Promise.all([teamGet(teamId), tableFor(query)]);
    return { team, tab: tabOf(query), show: playersShownQuery(query), table };
  }

  title() {
    return "Stats";
  }

  nav() {
    return teamNav(this.props.team.id);
  }

  tabUrl(tab: StatTab) {
    return statsQuery(this.props.team.id, tab, this.show);
  }

  // Active players are always listed; these add subs or inactive players
  // after them, or take them away again, keeping the current tab.
  showUrl(show: PlayersShown) {
    return statsQuery(this.props.team.id, this.tab, { ...this.show, ...show });
  }

  // A tab, or Show / Hide subs or inactive: its table in place of this one,
  // where the page is scrolled.
  async showTab(_: Event, link: HTMLAnchorElement) {
    let query: Query = Object.fromEntries(new URL(link.href).searchParams);
    this.tables = [await tableFor(query)];
    this.tab = tabOf(query);
    this.show = playersShownQuery(query);
  }

  render() {
    return (
      <>
        <h2 class="inline">{this.props.team.name}</h2>{" "}
        <a href={`/web/stats/edit?teamId=${this.props.team.id}`}>Edit</a>
        <div id="pageHelp" class="help-popover" popover="" aria-labelledby="pageHelpTitle">
          <div class="help-popover-head">
            <h2 id="pageHelpTitle">How this page works</h2>
            <button
              type="button"
              class="condense-padding"
              popovertarget="pageHelp"
              popovertargetaction="hide"
            >
              Close
            </button>
          </div>
          <div class="help-body">
            <p>
              Stats add up every game the team has played, from the times and scores kept during
              each match.
            </p>
            <ul>
              <li>
                <strong>Time played</strong>: how long each player was on the field, in total and at
                each position.
              </li>
              <li>
                <strong>% played</strong>: how much of each game a player was on the field, and
                their average.
              </li>
              <li>
                <strong>Points</strong>: goals and the other stats you count during a match.
              </li>
            </ul>
            <p>
              The tables list active players by name. <strong>Show subs</strong> and{" "}
              <strong>Show inactive</strong> add those players after them.
            </p>
            <p>
              <strong>Edit</strong> chooses which stats are counted, switches to basketball scoring,
              and sets when a player who has been on a long time is highlighted.
            </p>
          </div>
        </div>
        <nav id="statTabs" class="tabs" aria-label="Stats">
          {tabs.map(([tab, label]) => (
            <a
              key={tab}
              id={tab}
              href={this.tabUrl(tab)}
              onclick={this.showTab}
              aria-current={tab === this.tab ? "page" : null}
            >
              {label}
            </a>
          ))}
        </nav>
        <p id="statPlayers" class="stat-players">
          <a
            id="statSubs"
            href={this.showUrl({ subs: !this.show.subs })}
            onclick={this.showTab}
            role="button"
            class="nc-button condense-padding"
          >
            {this.show.subs ? "Hide subs" : "Show subs"}
          </a>{" "}
          <a
            id="statInactive"
            href={this.showUrl({ inactive: !this.show.inactive })}
            onclick={this.showTab}
            role="button"
            class="nc-button condense-padding"
          >
            {this.show.inactive ? "Hide inactive" : "Show inactive"}
          </a>
        </p>
        {this.tables.map((table) => (
          <StatsTable key={table} table={table} />
        ))}
      </>
    );
  }
}
