// A stats table (stats.page.tsx): a row per player, a column per position or
// stat, then one per game played.
import { formatShortDate } from "../../data/utils.js";

export interface Table {
  title: string;
  // After "Player".
  columns: string[];
  // A column each, after `columns`: the date over the opponent.
  games: { date: string; opponent?: string }[];
  rows: { name: string; cells: string[] }[];
}

function Row(props: { row: Table["rows"][number] }) {
  return (
    <tr>
      <th>{props.row.name}</th>
      {props.row.cells.map((cell, i) => (
        <td key={i}>{cell}</td>
      ))}
    </tr>
  );
}

export function StatsTable(props: { table: Table }) {
  return (
    <div id="statTables">
      <h3>{props.table.title}</h3>
      <div class="table-fade">
        <div class="overflow-auto table-scroll">
          <table class="sticky striped">
            <thead>
              <tr>
                <th>Player</th>
                {props.table.columns.map((column, i) => (
                  <th key={i}>{column}</th>
                ))}
                {props.table.games.map((game, i) => (
                  <th key={i} class="game-column">
                    <span>{formatShortDate(game.date)}</span> <small>{game.opponent}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.table.rows.map((row, i) => (
                <Row key={i} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
