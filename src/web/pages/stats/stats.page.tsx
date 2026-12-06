import { definePage, type LoadContext, type PageProps, type Query } from "../../app/page.js";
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
import { Help } from "../_help.js";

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

async function load({ query }: LoadContext): Promise<Props> {
  let { teamId } = await validateObject(query, queryTeamIdValidator);
  let [team, table] = await Promise.all([teamGet(teamId), tableFor(query)]);
  return { team, tab: tabOf(query), show: playersShownQuery(query), table };
}

function Stats(props: PageProps<Props>) {
  let tab = props.tab;
  let show = props.show;
  // The table, in a list of one: a new table is drawn anew.
  let tables = [props.table];

  function tabUrl(to: StatTab) {
    return statsQuery(props.team.id, to, show);
  }

  // Active players are always listed; these add subs or inactive players
  // after them, or take them away again, keeping the current tab.
  function showUrl(more: PlayersShown) {
    return statsQuery(props.team.id, tab, { ...show, ...more });
  }

  // A tab, or Show / Hide subs or inactive: its table in place of this one,
  // where the page is scrolled.
  async function showTab(_: Event, link: HTMLAnchorElement) {
    let query: Query = Object.fromEntries(new URL(link.href).searchParams);
    tables = [await tableFor(query)];
    tab = tabOf(query);
    show = playersShownQuery(query);
  }

  return (
    <>
      <h2 class="inline">{props.team.name}</h2>{" "}
      <a href={`/web/stats/edit?teamId=${props.team.id}`}>Edit</a>
      <Help>
        <p>
          Stats add up every game the team has played, from the times and scores kept during each
          match.
        </p>
        <ul>
          <li>
            <strong>Time played</strong>: how long each player was on the field, in total and at
            each position.
          </li>
          <li>
            <strong>% played</strong>: how much of each game a player was on the field, and their
            average.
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
          <strong>Edit</strong> chooses which stats are counted, switches to basketball scoring, and
          sets when a player who has been on a long time is highlighted.
        </p>
      </Help>
      <nav id="statTabs" class="tabs" aria-label="Stats">
        {tabs.map(([id, label]) => (
          <a
            key={id}
            id={id}
            href={tabUrl(id)}
            onclick={showTab}
            aria-current={id === tab ? "page" : null}
          >
            {label}
          </a>
        ))}
      </nav>
      <p id="statPlayers" class="stat-players">
        <a
          id="statSubs"
          href={showUrl({ subs: !show.subs })}
          onclick={showTab}
          role="button"
          class="nc-button condense-padding"
        >
          {show.subs ? "Hide subs" : "Show subs"}
        </a>{" "}
        <a
          id="statInactive"
          href={showUrl({ inactive: !show.inactive })}
          onclick={showTab}
          role="button"
          class="nc-button condense-padding"
        >
          {show.inactive ? "Hide inactive" : "Show inactive"}
        </a>
      </p>
      {tables.map((table) => (
        <StatsTable key={table} table={table} />
      ))}
    </>
  );
}

export default definePage({
  load,
  title() {
    return "Stats";
  },
  nav(props: Props) {
    return teamNav(props.team.id);
  },
  view: Stats,
});
