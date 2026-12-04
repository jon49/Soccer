// A stats table (stats.page.tsx): a row per player, a column per position or
// stat, then one per game played.
import { Component } from "../../app/runtime.js";
import { formatShortDate } from "../../data/utils.js";

export interface Table {
  title: string;
  // After "Player".
  columns: string[];
  // A column each, after `columns`: the date over the opponent.
  games: { date: string; opponent?: string }[];
  rows: { name: string; cells: string[] }[];
}

class Row extends Component<{ row: Table["rows"][number] }> {
  render() {
    return (
      <tr>
        <th>{this.props.row.name}</th>
        {this.props.row.cells.map((cell, i) => (
          <td key={i}>{cell}</td>
        ))}
      </tr>
    );
  }
}

export class StatsTable extends Component<{ table: Table }> {
  render() {
    return (
      <div id="statTables">
        <h3>{this.props.table.title}</h3>
        <div class="table-fade">
          <div class="overflow-auto table-scroll">
            <table class="sticky striped">
              <thead>
                <tr>
                  <th>Player</th>
                  {this.props.table.columns.map((column, i) => (
                    <th key={i}>{column}</th>
                  ))}
                  {this.props.table.games.map((game, i) => (
                    <th key={i} class="game-column">
                      <span>{formatShortDate(game.date)}</span> <small>{game.opponent}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {this.props.table.rows.map((row, i) => (
                  <Row key={i} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }
}
