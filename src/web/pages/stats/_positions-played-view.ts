import type { StatsView } from "./shared.js";
import { html } from "../../../../compiler/runtime.js";

export async function timePlayedView(o: StatsView) {
  let [positionPlayerStats, playerIdList, positionList, playerMap] = await Promise.all([
    o.positionPlayerStats(),
    o.playerIdList(),
    o.positions(),
    o.playerMap(),
  ]);

  let positions = positionList.flat();

  return html`
    <h3>Positions Played (Hours:Minutes:Seconds)</h3>
    <div class=table-fade><div class="overflow-auto table-scroll">
    <table class="sticky striped">
    <thead>
        <tr>
            <th>Player</th>
            ${positions.map((x) => html`<th>${x}</th>`)}
            <th>Total</th>
        </tr>
    </thead>
    <tbody>
        ${playerIdList.map((playerId) => {
          let totalTime = 0;
          for (let position of positions) {
            let stats = positionPlayerStats[position];
            if (!stats) continue;
            let playerStats = positionPlayerStats[position][playerId];
            if (!playerStats) continue;
            totalTime += playerStats.time;
          }
          return html`<tr><th>${playerMap.get(playerId)}</th>
            ${positions.map((position) => {
              let playerStats = positionPlayerStats[position]?.[playerId];
              return html`<td>${playerStats ? millisecondsToHourMinutes(playerStats.time) : ""}</td>`;
            })}
            <td>${millisecondsToHourMinutes(totalTime)}</td>
          </tr>`;
        })}
    </tbody>
    </table>
    </div></div>`;
}

function millisecondsToHourMinutes(milliseconds: number) {
  let seconds = Math.floor(milliseconds / 1e3);
  let minutes = Math.floor(seconds / 60);
  let hours = Math.floor(minutes / 60);
  minutes -= hours * 60;
  seconds -= minutes * 60 + hours * 60 * 60;
  return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}
